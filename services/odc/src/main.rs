//! One Orbital Data Center node. It keeps working without ground contact,
//! buffers what it did, and can hand its workload to a peer.
mod store;
mod work;

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering::Relaxed},
    },
    time::Duration,
};
use store::{Checkpoint, Refusal, Run, Store};
use tokio::time::{Instant, MissedTickBehavior, interval, sleep};

const LOW_POWER: f64 = 20.0;
/// Start copying early, so a slow link does not lose the race to low power.
const PREPARE_POWER: f64 = 40.0;
/// At most this many tiles may be left when a handoff pauses the workload.
const FINAL_TILES: u32 = 16;
const CHUNK: usize = 64 * 1024;

struct Node {
    id: String,
    peer: String,
    ground: String,
    lab: bool,
    tile_ms: u64,
    store: Mutex<Store>,
    peer_up: AtomicBool,
    /// Holds processing still for the last step of a handoff.
    paused: AtomicBool,
    http: reqwest::Client,
}
type Shared = Arc<Node>;
type Failure = (StatusCode, Json<Value>);

impl Node {
    fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().expect("store lock")
    }
}
fn env(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.into())
}
/// Storage failures are fatal: restart from the last commit instead of guessing.
fn must<T, E: std::fmt::Debug>(result: Result<T, E>) -> T {
    result.unwrap_or_else(|error| {
        eprintln!("storage failure: {error:?}");
        std::process::exit(1)
    })
}
fn refused(error: Refusal) -> Failure {
    let status = match error {
        Refusal::Unknown => StatusCode::NOT_FOUND,
        Refusal::Corrupt => StatusCode::UNPROCESSABLE_ENTITY,
        Refusal::Storage(_) => StatusCode::INTERNAL_SERVER_ERROR,
        _ => StatusCode::CONFLICT,
    };
    (status, Json(json!({ "code": format!("{error:?}") })))
}

#[tokio::main]
async fn main() {
    // `odc reference RUN` prints the digest of an uninterrupted run, so a test
    // can prove that a disrupted one produced the same bytes.
    let args: Vec<String> = std::env::args().collect();
    if let [_, command, run] = args.as_slice() {
        assert_eq!(command, "reference", "unknown command");
        let output: Vec<u8> = (1..=work::TILES)
            .flat_map(|id| work::screen(run, id))
            .collect();
        println!("{}", work::digest(&output));
        return;
    }
    let id = env("NODE_ID", "A");
    let path = format!("{}/odc-{id}.db", env("DATA_DIR", "."));
    let node = Arc::new(Node {
        store: Mutex::new(must(Store::open(&path, &id))),
        id,
        peer: env("PEER_URL", "http://127.0.0.1:7301"),
        ground: env("GROUND_URL", "http://127.0.0.1:7201"),
        lab: env("LAB", "0") == "1",
        tile_ms: env("TILE_MS", "250").parse().expect("TILE_MS"),
        peer_up: AtomicBool::new(false),
        paused: AtomicBool::new(false),
        // A lost link is silent, so every request needs its own deadline.
        http: reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(2))
            .pool_max_idle_per_host(0)
            .build()
            .expect("http client"),
    });
    // Bind first. A guard inside `if let` would still be held in its body.
    let unfinished = must(node.store().current());
    if let Some(run) = unfinished {
        must(node.store().event(
            &run.id,
            "node.restarted",
            json!({ "resumedAfterTile": run.done }),
        ));
    }
    let app = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/state", get(state))
        .route("/edge/v1/runs", post(accept))
        .route("/peer/v1/ping", get(|| async { "ok" }))
        .route("/peer/v1/stage", post(stage))
        .route("/peer/v1/activate", post(activate))
        .route("/lab/crash", post(crash))
        .layer(DefaultBodyLimit::max(8 << 20))
        .with_state(node.clone());
    tokio::spawn(process(node.clone()));
    tokio::spawn(housekeeping(node.clone()));
    tokio::spawn(watch_peer(node.clone()));
    tokio::spawn(handoff(node.clone()));
    tokio::spawn(uplink(node.clone()));
    tokio::spawn(downlink(node.clone()));
    let address = format!("{}:{}", env("HOST", "0.0.0.0"), env("PORT", "9101"));
    let listener = tokio::net::TcpListener::bind(&address).await.expect("bind");
    println!("ODC-{} listening on {address}", node.id);
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown())
        .await
        .expect("serve");
}
#[cfg(unix)]
async fn shutdown() {
    use tokio::signal::unix::{SignalKind, signal};
    let mut terminate = signal(SignalKind::terminate()).expect("signal");
    tokio::select! { _ = terminate.recv() => {}, _ = tokio::signal::ctrl_c() => {} }
}
#[cfg(not(unix))]
async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}

async fn state(State(node): State<Shared>) -> Json<Value> {
    let store = node.store();
    Json(json!({
        "node": node.id, "run": must(store.current()), "power": store.setting("power", initial_power(&node.id)),
        "backlog": must(store.backlog()), "peerUp": node.peer_up.load(Relaxed),
    }))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewRun {
    run_id: String,
    scratch_gb: u32,
}
async fn accept(
    State(node): State<Shared>,
    Json(new): Json<NewRun>,
) -> Result<Json<Value>, Failure> {
    if !(1..=4).contains(&new.scratch_gb) || new.run_id.is_empty() || new.run_id.len() > 64 {
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({ "code": "Invalid" })),
        ));
    }
    let mut store = node.store();
    if must(store.accept(&new.run_id, new.scratch_gb)) {
        must(store.save_setting("power", initial_power(&node.id)));
    }
    Ok(Json(json!({ "accepted": true })))
}
async fn stage(
    State(node): State<Shared>,
    Json(checkpoint): Json<Checkpoint>,
) -> Result<Json<Value>, Failure> {
    let mut store = node.store();
    if store.setting("power", initial_power(&node.id)) < LOW_POWER + 10.0 {
        return Err((
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "code": "LowPower" })),
        ));
    }
    let through = store.stage(&checkpoint).map_err(refused)?;
    Ok(Json(json!({ "throughTile": through })))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Activation {
    run_id: String,
    epoch: u32,
    through_tile: u32,
}
async fn activate(
    State(node): State<Shared>,
    Json(go): Json<Activation>,
) -> Result<StatusCode, Failure> {
    node.store()
        .activate(&go.run_id, go.epoch, go.through_tile)
        .map_err(refused)?;
    Ok(StatusCode::NO_CONTENT)
}
/// Lab only. Exit without cleanup, as a radiation upset or power fault would.
async fn crash(State(node): State<Shared>, _: Bytes) -> StatusCode {
    if !node.lab {
        return StatusCode::NOT_FOUND;
    }
    tokio::spawn(async {
        sleep(Duration::from_millis(50)).await;
        std::process::exit(137);
    });
    StatusCode::ACCEPTED
}

fn initial_power(node: &str) -> f64 {
    if node == "A" { 55.0 } else { 80.0 }
}
fn working(run: &Option<Run>) -> Option<&Run> {
    run.as_ref().filter(|run| run.role == "owner" && !run.ready)
}

/// Commit one tile per period while this node owns unfinished work.
async fn process(node: Shared) {
    let mut period = interval(Duration::from_millis(node.tile_ms));
    period.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        period.tick().await;
        if node.paused.load(Relaxed) {
            continue;
        }
        let run = must(node.store().current());
        let Some(run) = working(&run).cloned() else {
            continue;
        };
        let next = run.done + 1;
        let name = run.id.clone();
        let output = must(tokio::task::spawn_blocking(move || work::screen(&name, next)).await);
        match node.store().commit_tile(&run, next, &output) {
            // The handoff won the race. The new owner computes this tile.
            Ok(()) | Err(Refusal::Stale) => {}
            Err(error) => must(Err(error)),
        }
    }
}

/// Its own loop, because a dead link makes each check slow.
async fn watch_peer(node: Shared) {
    loop {
        let ping = node.http.get(format!("{}/peer/v1/ping", node.peer));
        let reply = ping.timeout(Duration::from_millis(1800)).send().await;
        let up = matches!(reply, Ok(reply) if reply.status().is_success());
        node.peer_up.store(up, Relaxed);
        sleep(Duration::from_secs(1)).await;
    }
}

/// Modeled power, plus one health sample a second.
async fn housekeeping(node: Shared) {
    let mut second = interval(Duration::from_secs(1));
    second.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        second.tick().await;
        let up = node.peer_up.load(Relaxed);
        let mut store = node.store();
        let run = must(store.current());
        let change = if working(&run).is_some() { -2.0 } else { 0.5 };
        let power = (store.setting("power", initial_power(&node.id)) + change).clamp(5.0, 95.0);
        must(store.save_setting("power", power));
        if let Some(run) = run.filter(|run| !run.delivered) {
            let sample = json!({
                "headroomPct": power, "peerUp": up, "backlog": must(store.backlog()),
                "role": run.role, "completed": run.done, "scratchGB": run.scratch_gb,
            });
            must(store.event(&run.id, "sample", sample));
        }
    }
}

async fn send_checkpoint(node: &Node, run: &Run, after: u32) -> Result<u32, String> {
    let checkpoint = must(node.store().checkpoint(run, after));
    let reply = node
        .http
        .post(format!("{}/peer/v1/stage", node.peer))
        .timeout(Duration::from_secs(20))
        .json(&checkpoint)
        .send()
        .await
        .map_err(|_| "Peer unreachable".to_string())?;
    if !reply.status().is_success() {
        return Err(format!("Peer refused: {}", reply.status().as_u16()));
    }
    let body: Value = reply
        .json()
        .await
        .map_err(|_| "Peer reply lost".to_string())?;
    Ok(body["throughTile"].as_u64().unwrap_or(0) as u32)
}

/// Copy the checkpoint ahead of need, then switch when power runs low.
async fn handoff(node: Shared) {
    let mut retry_at = Instant::now();
    // The run being copied and the last tile the peer confirmed for it.
    let mut copied = (String::new(), 0);
    loop {
        sleep(Duration::from_millis(200)).await;
        let (run, power) = {
            let store = node.store();
            (
                must(store.current()),
                store.setting("power", initial_power(&node.id)),
            )
        };
        // Finish an interrupted switch before anything else.
        if let Some(run) = run.as_ref().filter(|run| run.role == "released") {
            let go = json!({ "runId": run.id, "epoch": run.epoch + 1, "throughTile": run.done });
            let request = node.http.post(format!("{}/peer/v1/activate", node.peer));
            let reply = request
                .timeout(Duration::from_secs(3))
                .json(&go)
                .send()
                .await;
            if matches!(reply, Ok(reply) if reply.status().is_success()) {
                must(node.store().handed_over(run));
            }
            continue;
        }
        let Some(run) = working(&run).cloned() else {
            continue;
        };
        if power >= PREPARE_POWER || Instant::now() < retry_at {
            continue;
        }
        if copied.0 != run.id {
            copied = (run.id.clone(), 0);
        }
        if power >= LOW_POWER {
            if node.peer_up.load(Relaxed) && run.done >= copied.1 + 8 {
                match send_checkpoint(&node, &run, copied.1).await {
                    Ok(through) => copied.1 = through,
                    // Nothing depends on this copy yet. Start over later.
                    Err(_) => {
                        copied.1 = 0;
                        retry_at = Instant::now() + Duration::from_secs(1);
                    }
                }
            }
            continue;
        }
        must(node.store().event(&run.id, "migration.requested", json!({
            "reason": "Power headroom below 20%", "headroomPct": power, "copiedThroughTile": copied.1,
        })));
        let result = migrate(&node, copied.1).await;
        node.paused.store(false, Relaxed);
        if let Err(reason) = result {
            must(
                node.store()
                    .event(&run.id, "migration.deferred", json!({ "reason": reason })),
            );
            copied.1 = 0;
            retry_at = Instant::now() + Duration::from_secs(5);
        }
    }
}
/// Tiles keep landing during each copy. Once the rest is small, pause work and
/// send it, then give up ownership. The caller always lifts the pause.
async fn migrate(node: &Node, mut through: u32) -> Result<(), String> {
    if !node.peer_up.load(Relaxed) {
        return Err("Peer unreachable".into());
    }
    for _ in 0..20 {
        let run = must(node.store().current()).ok_or("Run missing")?;
        if run.ready {
            return Err("Workload already finished".into());
        }
        if run.done - through.min(run.done) <= FINAL_TILES {
            node.paused.store(true, Relaxed);
        }
        through = send_checkpoint(node, &run, through).await?;
        let mut store = node.store();
        let latest = must(store.current()).ok_or("Run missing")?;
        if latest.done == through {
            return store.release(&latest).map_err(|error| format!("{error:?}"));
        }
    }
    Err("Peer link too slow to catch up".into())
}

/// Deliver buffered events in order, deleting only what ground acknowledged.
async fn uplink(node: Shared) {
    let mut wait = 250;
    let mut connected = true;
    loop {
        let (last, events) = must(node.store().pending(64));
        let Some(run) = events
            .first()
            .and_then(|event| event["runId"].as_str())
            .map(String::from)
        else {
            sleep(Duration::from_millis(250)).await;
            continue;
        };
        let request = node
            .http
            .post(format!("{}/internal/v1/events", node.ground));
        let batch = json!({ "source": node.id, "runId": run, "events": events });
        let reply = request
            .timeout(Duration::from_millis(3500))
            .json(&batch)
            .send()
            .await;
        if matches!(reply, Ok(reply) if reply.status().is_success()) {
            let mut store = node.store();
            must(store.acknowledged(&run, last));
            if !connected {
                must(store.event(&run, "ground.contact", json!({ "up": true })));
            }
            (connected, wait) = (true, 250);
        } else {
            if connected {
                must(
                    node.store()
                        .event(&run, "ground.contact", json!({ "up": false })),
                );
            }
            connected = false;
            sleep(Duration::from_millis(wait)).await;
            wait = (wait * 2).min(1500);
        }
    }
}

/// Send the finished artifact in pieces, always from ground's own offset.
async fn downlink(node: Shared) {
    loop {
        sleep(Duration::from_millis(250)).await;
        let run = must(node.store().current());
        let Some(run) = run.filter(|run| run.role == "owner" && run.ready && !run.delivered) else {
            continue;
        };
        let artifact = must(node.store().artifact(&run.id));
        let digest = work::digest(&artifact);
        let url = format!("{}/internal/v1/runs/{}/artifact", node.ground, run.id);
        while let Some(offset) = ground_offset(&node, &url).await {
            if offset >= artifact.len() {
                must(node.store().delivered(&run.id));
                break;
            }
            let end = (offset + CHUNK).min(artifact.len());
            let sent = node
                .http
                .post(format!(
                    "{url}?offset={offset}&total={}&digest={digest}&source={}",
                    artifact.len(),
                    node.id
                ))
                .header("content-type", "application/octet-stream")
                .timeout(Duration::from_secs(8))
                .body(artifact[offset..end].to_vec())
                .send()
                .await;
            if !matches!(sent, Ok(reply) if reply.status().is_success()) {
                break;
            }
        }
    }
}
async fn ground_offset(node: &Node, url: &str) -> Option<usize> {
    let reply = node
        .http
        .get(url)
        .timeout(Duration::from_secs(3))
        .send()
        .await
        .ok()?;
    let body: Value = reply.error_for_status().ok()?.json().await.ok()?;
    body["offset"].as_u64().map(|offset| offset as usize)
}
