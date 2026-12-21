//! Durable node state. Every ownership change commits together with the event
//! that describes it, so a crash can never separate the two.
use crate::work;
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub struct Store {
    db: Connection,
    node: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tile {
    pub id: u32,
    pub owner: String,
    pub epoch: u32,
    pub digest: String,
    /// Base64 in transit, raw bytes at rest.
    pub output: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkpoint {
    pub run_id: String,
    pub scratch_gb: u32,
    pub epoch: u32,
    pub tiles: Vec<Tile>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub id: String,
    pub scratch_gb: u32,
    pub role: String,
    pub epoch: u32,
    pub done: u32,
    pub ready: bool,
    pub delivered: bool,
}

#[derive(Debug, PartialEq)]
pub enum Refusal {
    Stale,
    Gap,
    Corrupt,
    Unknown,
    Storage(String),
}
impl From<rusqlite::Error> for Refusal {
    fn from(error: rusqlite::Error) -> Self {
        Refusal::Storage(error.to_string())
    }
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn emit(
    tx: &Transaction,
    node: &str,
    run: &str,
    kind: &str,
    payload: Value,
) -> rusqlite::Result<()> {
    tx.execute("INSERT INTO outbox(run, body) VALUES (?1, '')", [run])?;
    let seq = tx.last_insert_rowid();
    let body = json!({
        "v": 1, "runId": run, "eventId": format!("{run}-{node}-{seq}"),
        "kind": kind, "source": node, "observedAt": now(), "payload": payload,
    });
    tx.execute(
        "UPDATE outbox SET body = ?1 WHERE seq = ?2",
        params![body.to_string(), seq],
    )?;
    Ok(())
}

fn done(db: &Connection, run: &str) -> rusqlite::Result<u32> {
    db.query_row("SELECT count(*) FROM tiles WHERE run = ?1", [run], |r| {
        r.get(0)
    })
}

fn assemble(db: &Connection, run: &str) -> rusqlite::Result<Vec<u8>> {
    let mut query = db.prepare("SELECT output FROM tiles WHERE run = ?1 ORDER BY id")?;
    let parts = query.query_map([run], |r| r.get::<_, Vec<u8>>(0))?;
    parts
        .collect::<Result<Vec<_>, _>>()
        .map(|parts| parts.concat())
}

impl Store {
    pub fn open(path: &str, node: &str) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
             CREATE TABLE IF NOT EXISTS runs(
               id TEXT PRIMARY KEY, scratch INTEGER NOT NULL, role TEXT NOT NULL,
               epoch INTEGER NOT NULL, ready INTEGER NOT NULL DEFAULT 0,
               delivered INTEGER NOT NULL DEFAULT 0);
             CREATE TABLE IF NOT EXISTS tiles(
               run TEXT NOT NULL, id INTEGER NOT NULL, owner TEXT NOT NULL, epoch INTEGER NOT NULL,
               digest TEXT NOT NULL, output BLOB NOT NULL, PRIMARY KEY(run, id));
             CREATE TABLE IF NOT EXISTS outbox(
               seq INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT NOT NULL, body TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value REAL NOT NULL);",
        )?;
        Ok(Self {
            db,
            node: node.into(),
        })
    }

    pub fn event(&mut self, run: &str, kind: &str, payload: Value) -> rusqlite::Result<()> {
        let tx = self.db.transaction()?;
        emit(&tx, &self.node, run, kind, payload)?;
        tx.commit()
    }

    pub fn setting(&self, key: &str, default: f64) -> f64 {
        self.db
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .unwrap_or(default)
    }
    pub fn save_setting(&self, key: &str, value: f64) -> rusqlite::Result<()> {
        self.db
            .execute(
                "INSERT OR REPLACE INTO settings VALUES (?1, ?2)",
                params![key, value],
            )
            .map(|_| ())
    }

    pub fn run(&self, id: &str) -> rusqlite::Result<Option<Run>> {
        let row = self
            .db
            .query_row(
                "SELECT id, scratch, role, epoch, ready, delivered FROM runs WHERE id = ?1",
                [id],
                |r| {
                    Ok(Run {
                        id: r.get(0)?,
                        scratch_gb: r.get(1)?,
                        role: r.get(2)?,
                        epoch: r.get(3)?,
                        done: 0,
                        ready: r.get(4)?,
                        delivered: r.get(5)?,
                    })
                },
            )
            .optional()?;
        row.map(|mut run| {
            run.done = done(&self.db, &run.id)?;
            Ok(run)
        })
        .transpose()
    }

    /// The oldest run this node must still finish, or else the latest it knows.
    pub fn current(&self) -> rusqlite::Result<Option<Run>> {
        let id: Option<String> = self
            .db
            .query_row(
                "SELECT id FROM (SELECT id, rowid AS n,
                   delivered = 0 AND role IN ('owner', 'released') AS active FROM runs)
                 ORDER BY active DESC, CASE WHEN active THEN n ELSE -n END LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        id.map_or(Ok(None), |id| self.run(&id))
    }

    /// Accept a run from ground. Repeats are harmless.
    pub fn accept(&mut self, id: &str, scratch_gb: u32) -> rusqlite::Result<bool> {
        let tx = self.db.transaction()?;
        let added = tx.execute(
            "INSERT OR IGNORE INTO runs(id, scratch, role, epoch) VALUES (?1, ?2, 'owner', 1)",
            params![id, scratch_gb],
        )? == 1;
        if added {
            emit(
                &tx,
                &self.node,
                id,
                "edge.ack",
                json!({ "owner": self.node, "epoch": 1 }),
            )?;
        }
        tx.commit()?;
        Ok(added)
    }

    /// Commit the next tile, but only while this node still owns the epoch.
    pub fn commit_tile(&mut self, run: &Run, id: u32, output: &[u8]) -> Result<(), Refusal> {
        let tx = self.db.transaction()?;
        let owns: bool = tx.query_row(
            "SELECT role = 'owner' AND epoch = ?2 FROM runs WHERE id = ?1",
            params![run.id, run.epoch],
            |r| r.get(0),
        )?;
        if !owns {
            return Err(Refusal::Stale);
        }
        if done(&tx, &run.id)? + 1 != id {
            return Err(Refusal::Gap);
        }
        tx.execute(
            "INSERT INTO tiles VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                run.id,
                id,
                self.node,
                run.epoch,
                work::digest(output),
                output
            ],
        )?;
        emit(
            &tx,
            &self.node,
            &run.id,
            "tiles.committed",
            json!({ "first": id, "last": id, "owner": self.node, "epoch": run.epoch }),
        )?;
        if id == work::TILES {
            tx.execute("UPDATE runs SET ready = 1 WHERE id = ?1", [&run.id])?;
            let artifact = assemble(&tx, &run.id)?;
            emit(
                &tx,
                &self.node,
                &run.id,
                "output.ready",
                json!({
                    "bytes": artifact.len(), "digestHex": work::digest(&artifact),
                }),
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn artifact(&self, run: &str) -> rusqlite::Result<Vec<u8>> {
        assemble(&self.db, run)
    }

    pub fn checkpoint(&self, run: &Run, after: u32) -> rusqlite::Result<Checkpoint> {
        let mut query = self.db.prepare(
            "SELECT id, owner, epoch, digest, output FROM tiles WHERE run = ?1 AND id > ?2 ORDER BY id",
        )?;
        let tiles = query
            .query_map(params![run.id, after], |r| {
                Ok(Tile {
                    id: r.get(0)?,
                    owner: r.get(1)?,
                    epoch: r.get(2)?,
                    digest: r.get(3)?,
                    output: STANDARD.encode(r.get::<_, Vec<u8>>(4)?),
                })
            })?
            .collect::<Result<_, _>>()?;
        Ok(Checkpoint {
            run_id: run.id.clone(),
            scratch_gb: run.scratch_gb,
            epoch: run.epoch,
            tiles,
        })
    }

    /// Hold a peer's checkpoint without owning it. Staging can never publish.
    pub fn stage(&mut self, checkpoint: &Checkpoint) -> Result<u32, Refusal> {
        let tx = self.db.transaction()?;
        let run = &checkpoint.run_id;
        let held: Option<(String, u32)> = tx
            .query_row("SELECT role, epoch FROM runs WHERE id = ?1", [run], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?;
        if held.is_some_and(|(role, epoch)| role != "staged" || epoch > checkpoint.epoch) {
            return Err(Refusal::Stale);
        }
        tx.execute(
            "INSERT INTO runs(id, scratch, role, epoch) VALUES (?1, ?2, 'staged', ?3)
             ON CONFLICT(id) DO UPDATE SET role = 'staged', epoch = ?3",
            params![run, checkpoint.scratch_gb, checkpoint.epoch],
        )?;
        for tile in &checkpoint.tiles {
            let output = STANDARD
                .decode(&tile.output)
                .map_err(|_| Refusal::Corrupt)?;
            if work::digest(&output) != tile.digest {
                return Err(Refusal::Corrupt);
            }
            tx.execute(
                "INSERT OR IGNORE INTO tiles VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![run, tile.id, tile.owner, tile.epoch, tile.digest, output],
            )?;
        }
        let count = done(&tx, run)?;
        let last: u32 = tx.query_row(
            "SELECT coalesce(max(id), 0) FROM tiles WHERE run = ?1",
            [run],
            |r| r.get(0),
        )?;
        if count != last {
            return Err(Refusal::Gap);
        }
        emit(
            &tx,
            &self.node,
            run,
            "checkpoint.staged",
            json!({ "throughTile": last }),
        )?;
        tx.commit()?;
        Ok(last)
    }

    /// Give up ownership. After this commit the source can never write again,
    /// even if the peer has not heard yet. A pause is possible, two owners are not.
    pub fn release(&mut self, run: &Run) -> Result<(), Refusal> {
        let changed = self.db.execute(
            "UPDATE runs SET role = 'released' WHERE id = ?1 AND role = 'owner' AND epoch = ?2",
            params![run.id, run.epoch],
        )?;
        if changed == 1 {
            Ok(())
        } else {
            Err(Refusal::Stale)
        }
    }

    pub fn handed_over(&mut self, run: &Run) -> rusqlite::Result<()> {
        self.db
            .execute(
                "UPDATE runs SET role = 'done' WHERE id = ?1 AND role = 'released'",
                [&run.id],
            )
            .map(|_| ())
    }

    /// Start owning a staged run at the next epoch. Safe to repeat.
    pub fn activate(&mut self, run: &str, epoch: u32, through: u32) -> Result<(), Refusal> {
        let tx = self.db.transaction()?;
        let (role, held): (String, u32) = tx
            .query_row("SELECT role, epoch FROM runs WHERE id = ?1", [run], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?
            .ok_or(Refusal::Unknown)?;
        if held == epoch && role != "staged" {
            return Ok(());
        }
        if role != "staged" || held + 1 != epoch {
            return Err(Refusal::Stale);
        }
        if done(&tx, run)? != through {
            return Err(Refusal::Gap);
        }
        tx.execute(
            "UPDATE runs SET role = 'owner', epoch = ?2 WHERE id = ?1",
            params![run, epoch],
        )?;
        emit(
            &tx,
            &self.node,
            run,
            "owner.changed",
            json!({
                "to": self.node, "epoch": epoch, "throughTile": through,
            }),
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn delivered(&mut self, run: &str) -> rusqlite::Result<()> {
        self.db
            .execute("UPDATE runs SET delivered = 1 WHERE id = ?1", [run])
            .map(|_| ())
    }

    pub fn backlog(&self) -> rusqlite::Result<u32> {
        self.db
            .query_row("SELECT count(*) FROM outbox", [], |r| r.get(0))
    }
    /// The oldest unsent events for one run, in order.
    pub fn pending(&self, limit: u32) -> rusqlite::Result<(i64, Vec<Value>)> {
        let mut query = self.db.prepare(
            "SELECT seq, body FROM outbox
             WHERE run = (SELECT run FROM outbox ORDER BY seq LIMIT 1) ORDER BY seq LIMIT ?1",
        )?;
        let rows = query
            .query_map([limit], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let last = rows.last().map_or(0, |row| row.0);
        Ok((
            last,
            rows.iter()
                .filter_map(|row| serde_json::from_str(&row.1).ok())
                .collect(),
        ))
    }
    pub fn acknowledged(&mut self, run: &str, last: i64) -> rusqlite::Result<()> {
        self.db
            .execute(
                "DELETE FROM outbox WHERE run = ?1 AND seq <= ?2",
                params![run, last],
            )
            .map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn node(name: &str) -> Store {
        Store::open(":memory:", name).unwrap()
    }
    fn process(store: &mut Store, count: u32) {
        for _ in 0..count {
            let run = store.current().unwrap().unwrap();
            let id = run.done + 1;
            store
                .commit_tile(&run, id, &work::screen(&run.id, id))
                .unwrap();
        }
    }
    fn stage_all(a: &Store, b: &mut Store) -> u32 {
        let run = a.current().unwrap().unwrap();
        b.stage(&a.checkpoint(&run, 0).unwrap()).unwrap()
    }

    #[test]
    fn handoff_keeps_one_owner_and_identical_output() {
        let (mut a, mut b, mut alone) = (node("A"), node("B"), node("A"));
        a.accept("r", 3).unwrap();
        alone.accept("r", 3).unwrap();
        process(&mut a, 40);
        let through = stage_all(&a, &mut b);
        let stale = a.current().unwrap().unwrap();
        a.release(&stale).unwrap();
        assert_eq!(a.commit_tile(&stale, 41, b"late"), Err(Refusal::Stale));
        b.activate("r", 2, through).unwrap();
        b.activate("r", 2, through).unwrap();
        process(&mut b, 80);
        process(&mut alone, 120);
        assert_eq!(b.artifact("r").unwrap(), alone.artifact("r").unwrap());
    }

    #[test]
    fn staged_runs_cannot_write_and_stale_epochs_are_refused() {
        let (mut a, mut b) = (node("A"), node("B"));
        a.accept("r", 3).unwrap();
        process(&mut a, 5);
        let through = stage_all(&a, &mut b);
        let staged = b.current().unwrap().unwrap();
        assert_eq!(b.commit_tile(&staged, 6, b"early"), Err(Refusal::Stale));
        assert_eq!(b.activate("r", 3, through), Err(Refusal::Stale));
        assert_eq!(b.activate("r", 2, through + 1), Err(Refusal::Gap));
        b.activate("r", 2, through).unwrap();
        let run = a.current().unwrap().unwrap();
        assert_eq!(
            b.stage(&a.checkpoint(&run, 0).unwrap()),
            Err(Refusal::Stale)
        );
    }

    #[test]
    fn damaged_or_partial_checkpoints_are_rejected_whole() {
        let (mut a, mut b) = (node("A"), node("B"));
        a.accept("r", 3).unwrap();
        process(&mut a, 5);
        let run = a.current().unwrap().unwrap();
        let mut damaged = a.checkpoint(&run, 0).unwrap();
        damaged.tiles[3].output = STANDARD.encode(b"noise");
        assert_eq!(b.stage(&damaged), Err(Refusal::Corrupt));
        assert_eq!(b.stage(&a.checkpoint(&run, 2).unwrap()), Err(Refusal::Gap));
        assert!(b.current().unwrap().is_none());
    }

    #[test]
    fn a_restart_resumes_from_committed_tiles_and_unsent_events() {
        let path = std::env::temp_dir().join(format!("odc-test-{}.db", std::process::id()));
        let path = path.to_str().unwrap();
        let mut a = Store::open(path, "A").unwrap();
        a.accept("r", 3).unwrap();
        process(&mut a, 9);
        let backlog = a.backlog().unwrap();
        drop(a);
        let mut a = Store::open(path, "A").unwrap();
        assert_eq!(a.current().unwrap().unwrap().done, 9);
        assert_eq!(a.backlog().unwrap(), backlog);
        let (last, events) = a.pending(4).unwrap();
        assert_eq!(events.len(), 4);
        a.acknowledged("r", last).unwrap();
        assert_eq!(a.backlog().unwrap(), backlog - 4);
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{path}{suffix}"));
        }
    }
}
