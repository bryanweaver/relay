import pg from 'pg'
import type {
  NodeEvent,
  Receipt,
  StoredEvent,
} from '../../packages/contracts/cluster'

export type RunRow = {
  id: string
  scratchGb: number
  requestKey: string
  createdAt: string
  receipt: Receipt | null
}

export interface Store {
  /** Returns the existing run when the request key was already used. */
  createRun(id: string, key: string, scratchGb: number): Promise<RunRow>
  run(id: string): Promise<RunRow | null>
  runs(): Promise<RunRow[]>
  /** Commit new events in order. Known event IDs are skipped. */
  append(runId: string, events: NodeEvent[]): Promise<StoredEvent[]>
  events(runId: string, after: number, limit: number): Promise<StoredEvent[]>
  offset(runId: string): Promise<number>
  /** Append at exactly this offset, or return null and change nothing. */
  addChunk(runId: string, offset: number, chunk: Buffer): Promise<number | null>
  artifact(runId: string): Promise<Buffer>
  clearArtifact(runId: string): Promise<void>
  saveReceipt(receipt: Receipt): Promise<void>
  ready(): Promise<boolean>
  close(): Promise<void>
}

/** Keeps everything in this process. For local use and tests. */
export class MemoryStore implements Store {
  private rows = new Map<string, RunRow>()
  private log = new Map<string, StoredEvent[]>()
  private seen = new Set<string>()
  private data = new Map<string, Buffer>()

  async createRun(id: string, requestKey: string, scratchGb: number) {
    for (const row of this.rows.values())
      if (row.requestKey === requestKey) return row
    const createdAt = new Date().toISOString()
    const row = { id, scratchGb, requestKey, createdAt, receipt: null }
    this.rows.set(id, row)
    this.log.set(id, [])
    return row
  }
  async run(id: string) {
    return this.rows.get(id) ?? null
  }
  async runs() {
    return [...this.rows.values()].reverse().slice(0, 20)
  }
  async append(runId: string, events: NodeEvent[]) {
    const log = this.log.get(runId)
    if (!log) throw Error('Unknown run')
    const added: StoredEvent[] = []
    for (const event of events) {
      if (this.seen.has(event.eventId)) continue
      this.seen.add(event.eventId)
      const receivedAt = new Date().toISOString()
      const stored = { ...event, cursor: log.length + 1, receivedAt }
      log.push(stored)
      added.push(stored)
    }
    return added
  }
  async events(runId: string, after: number, limit: number) {
    return (this.log.get(runId) ?? []).slice(after, after + limit)
  }
  async offset(runId: string) {
    return this.data.get(runId)?.length ?? 0
  }
  async addChunk(runId: string, offset: number, chunk: Buffer) {
    const held = this.data.get(runId) ?? Buffer.alloc(0)
    if (held.length !== offset) return null
    this.data.set(runId, Buffer.concat([held, chunk]))
    return offset + chunk.length
  }
  async artifact(runId: string) {
    return this.data.get(runId) ?? Buffer.alloc(0)
  }
  async clearArtifact(runId: string) {
    this.data.delete(runId)
  }
  async saveReceipt(receipt: Receipt) {
    const row = this.rows.get(receipt.runId)
    if (row) row.receipt = receipt
  }
  async ready() {
    return true
  }
  async close() {}
}

const schema = `
CREATE TABLE IF NOT EXISTS runs (
  id text PRIMARY KEY,
  request_key text NOT NULL UNIQUE,
  scratch_gb integer NOT NULL CHECK (scratch_gb BETWEEN 1 AND 4),
  last_cursor bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS events (
  run_id text NOT NULL REFERENCES runs(id),
  cursor bigint NOT NULL,
  event_id text NOT NULL UNIQUE,
  received_at timestamptz NOT NULL,
  body jsonb NOT NULL,
  PRIMARY KEY (run_id, cursor)
);
CREATE TABLE IF NOT EXISTS chunks (
  run_id text NOT NULL REFERENCES runs(id),
  start integer NOT NULL,
  data bytea NOT NULL,
  PRIMARY KEY (run_id, start)
);
CREATE TABLE IF NOT EXISTS receipts (
  run_id text PRIMARY KEY REFERENCES runs(id),
  body jsonb NOT NULL
);`
const runQuery = `SELECT id, request_key, scratch_gb, created_at, receipts.body AS receipt
  FROM runs LEFT JOIN receipts ON receipts.run_id = runs.id`
const toRun = (row: Record<string, unknown>): RunRow => ({
  id: row.id as string,
  requestKey: row.request_key as string,
  scratchGb: row.scratch_gb as number,
  createdAt: (row.created_at as Date).toISOString(),
  receipt: row.receipt as Receipt | null,
})
const toEvent = (row: Record<string, unknown>): StoredEvent => ({
  ...(row.body as NodeEvent),
  cursor: Number(row.cursor),
  receivedAt: (row.received_at as Date).toISOString(),
})

export class PostgresStore implements Store {
  private constructor(private pool: pg.Pool) {}

  static async connect(connectionString: string) {
    const pool = new pg.Pool({ connectionString, max: 8 })
    // An idle client can lose its server. The pool replaces it on next use.
    pool.on('error', (error) => console.error(error.message))
    for (let attempt = 1; ; attempt++) {
      try {
        await pool.query(schema)
        return new PostgresStore(pool)
      } catch (error) {
        if (attempt === 30) throw error
        await new Promise((resolve) => setTimeout(resolve, 1000))
      }
    }
  }
  private async transaction<T>(work: (db: pg.PoolClient) => Promise<T>) {
    const db = await this.pool.connect()
    try {
      await db.query('BEGIN')
      const result = await work(db)
      await db.query('COMMIT')
      return result
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      db.release()
    }
  }
  /** One writer per run at a time keeps cursors contiguous. */
  private async lock(db: pg.PoolClient, runId: string) {
    const { rows } = await db.query(
      'SELECT last_cursor FROM runs WHERE id = $1 FOR UPDATE',
      [runId],
    )
    if (!rows[0]) throw Error('Unknown run')
    return Number(rows[0].last_cursor)
  }
  async createRun(id: string, key: string, scratchGb: number) {
    await this.pool.query(
      `INSERT INTO runs (id, request_key, scratch_gb) VALUES ($1, $2, $3)
       ON CONFLICT (request_key) DO NOTHING`,
      [id, key, scratchGb],
    )
    const { rows } = await this.pool.query(
      runQuery + ' WHERE request_key = $1',
      [key],
    )
    return toRun(rows[0])
  }
  async run(id: string) {
    const { rows } = await this.pool.query(runQuery + ' WHERE id = $1', [id])
    return rows[0] ? toRun(rows[0]) : null
  }
  async runs() {
    const { rows } = await this.pool.query(
      runQuery + ' ORDER BY created_at DESC LIMIT 20',
    )
    return rows.map(toRun)
  }
  append(runId: string, events: NodeEvent[]) {
    return this.transaction(async (db) => {
      let cursor = await this.lock(db, runId)
      const added: StoredEvent[] = []
      for (const event of events) {
        const { rows } = await db.query(
          `INSERT INTO events (run_id, cursor, event_id, received_at, body)
           VALUES ($1, $2, $3, date_trunc('milliseconds', clock_timestamp()), $4)
           ON CONFLICT (event_id) DO NOTHING RETURNING cursor, received_at, body`,
          [runId, cursor + 1, event.eventId, event],
        )
        if (!rows[0]) continue
        cursor++
        added.push(toEvent(rows[0]))
      }
      await db.query('UPDATE runs SET last_cursor = $2 WHERE id = $1', [
        runId,
        cursor,
      ])
      return added
    })
  }
  async events(runId: string, after: number, limit: number) {
    const { rows } = await this.pool.query(
      `SELECT cursor, received_at, body FROM events
       WHERE run_id = $1 AND cursor > $2 ORDER BY cursor LIMIT $3`,
      [runId, after, limit],
    )
    return rows.map(toEvent)
  }
  private async held(db: pg.Pool | pg.PoolClient, runId: string) {
    const { rows } = await db.query(
      'SELECT coalesce(sum(length(data)), 0)::int AS size FROM chunks WHERE run_id = $1',
      [runId],
    )
    return rows[0].size as number
  }
  offset(runId: string) {
    return this.held(this.pool, runId)
  }
  addChunk(runId: string, offset: number, chunk: Buffer) {
    return this.transaction(async (db) => {
      await this.lock(db, runId)
      if ((await this.held(db, runId)) !== offset) return null
      await db.query('INSERT INTO chunks VALUES ($1, $2, $3)', [
        runId,
        offset,
        chunk,
      ])
      return offset + chunk.length
    })
  }
  async artifact(runId: string) {
    const { rows } = await this.pool.query(
      'SELECT data FROM chunks WHERE run_id = $1 ORDER BY start',
      [runId],
    )
    return Buffer.concat(rows.map((row) => row.data as Buffer))
  }
  async clearArtifact(runId: string) {
    await this.pool.query('DELETE FROM chunks WHERE run_id = $1', [runId])
  }
  async saveReceipt(receipt: Receipt) {
    await this.pool.query(
      'INSERT INTO receipts VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [receipt.runId, receipt],
    )
  }
  async ready() {
    return this.pool.query('SELECT 1').then(
      () => true,
      () => false,
    )
  }
  async close() {
    await this.pool.end()
  }
}
