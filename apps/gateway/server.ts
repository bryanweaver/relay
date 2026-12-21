import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import express, { type Request, type Response } from 'express'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  groundView,
  tiles,
  type NodeEvent,
  type Receipt,
  type StoredEvent,
} from '../../packages/contracts/cluster'
import type { Store } from './store'

export type Options = {
  store: Store
  /** Where to send new runs. The path crosses the emulated uplink. */
  uplink: string
  /** The link emulator's control address. Unset disables lab controls. */
  lab?: string
  /** The built site, served from the same origin. */
  site?: string
  heartbeatMs?: number
  retryMs?: number
}
const kinds = new Set([
  'edge.ack',
  'sample',
  'tiles.committed',
  'migration.requested',
  'migration.deferred',
  'checkpoint.staged',
  'owner.changed',
  'output.ready',
  'ground.contact',
  'node.restarted',
])
const maxArtifact = 8 << 20
const page = 500

function isEvent(value: unknown, runId: string, source: string) {
  const event = value as NodeEvent
  return (
    !!event &&
    event.v === 1 &&
    event.runId === runId &&
    event.source === source &&
    typeof event.eventId === 'string' &&
    event.eventId.length <= 160 &&
    kinds.has(event.kind) &&
    Number.isFinite(Date.parse(event.observedAt)) &&
    !!event.payload &&
    typeof event.payload === 'object'
  )
}

export function createGateway(options: Options) {
  const { store, uplink, lab, site } = options
  const app = express()
  const server = createServer(app)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const watchers = new Map<string, Set<() => void>>()
  const count = { received: 0, duplicate: 0, bytes: 0, verified: 0, failed: 0 }
  let closing = false
  app.disable('x-powered-by')
  /** Browsers send Origin. Other sites may not control a local cluster. */
  const foreign = (headers: { origin?: string; host?: string }) =>
    !!headers.origin && URL.parse(headers.origin)?.host !== headers.host
  app.use((req, res, next) => {
    if (req.method !== 'GET' && foreign(req.headers))
      res.status(403).json({ code: 'foreign_origin' })
    else next()
  })

  const announce = (runId: string) =>
    watchers.get(runId)?.forEach((notify) => notify())
  async function record(
    runId: string,
    kind: string,
    payload: NodeEvent['payload'],
  ) {
    const observedAt = new Date().toISOString()
    const eventId = `${runId}-ground-${randomUUID()}`
    await store.append(runId, [
      { v: 1, runId, eventId, kind, source: 'ground', observedAt, payload },
    ])
    announce(runId)
  }
  async function allEvents(runId: string) {
    const all: StoredEvent[] = []
    for (;;) {
      const next = await store.events(runId, all.length, page)
      all.push(...next)
      if (next.length < page) return all
    }
  }

  // Send a run up until an ODC accepts it. Repeats are harmless there.
  const pending = new Set<string>()
  async function dispatch(runId: string, scratchGb: number) {
    if (pending.has(runId)) return
    pending.add(runId)
    while (!closing) {
      const sent = await fetch(`${uplink}/edge/v1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify({ runId, scratchGb }),
        signal: AbortSignal.timeout(3500),
      }).then(
        (reply) => reply.ok,
        () => false,
      )
      if (sent) break
      await new Promise((r) => setTimeout(r, options.retryMs ?? 1000))
    }
    pending.delete(runId)
  }
  async function resume() {
    for (const run of await store.runs()) {
      if (run.receipt) continue
      const events = await allEvents(run.id)
      if (!events.length) void dispatch(run.id, run.scratchGb)
      // A restart may land between the last chunk and its verification.
      const output = groundView(events).output
      if (output && (await store.offset(run.id)) === output.bytes)
        await verify(run.id, output.digestHex)
    }
  }

  app.get('/healthz', (_, res) => void res.send('ok'))
  app.get('/readyz', async (_, res) => {
    res.sendStatus((await store.ready()) ? 200 : 503)
  })
  app.get('/metrics', (_, res) => {
    let clients = 0
    watchers.forEach((set) => (clients += set.size))
    res.type('text/plain').send(
      [
        ['relay_events_received_total', 'counter', count.received],
        ['relay_events_duplicate_total', 'counter', count.duplicate],
        ['relay_artifact_bytes_total', 'counter', count.bytes],
        ['relay_runs_verified_total', 'counter', count.verified],
        ['relay_verification_failures_total', 'counter', count.failed],
        ['relay_stream_clients', 'gauge', clients],
      ]
        .map(
          ([name, type, value]) => `# TYPE ${name} ${type}\n${name} ${value}\n`,
        )
        .join(''),
    )
  })

  const json = express.json({ limit: '1mb' })
  app.post('/v1/runs', json, async (req, res) => {
    const key = req.get('idempotency-key')
    const scratch: unknown = req.body?.scratchGb
    if (!key || key.length > 128 || !Number.isInteger(scratch))
      return void res.status(400).json({ code: 'invalid_request' })
    if ((scratch as number) < 1 || (scratch as number) > 4)
      return void res
        .status(422)
        .json({ code: 'scratch_quota', availableGb: 4 })
    const id = randomUUID().slice(0, 8)
    const run = await store.createRun(id, key, scratch as number)
    if (run.scratchGb !== scratch)
      return void res.status(409).json({ code: 'idempotency_conflict' })
    if (run.id === id) void dispatch(run.id, run.scratchGb)
    res.status(202).json({ runId: run.id, createdAt: run.createdAt })
  })
  app.get('/v1/runs', async (_, res) => {
    const runs = await store.runs()
    res.json(
      runs.map(({ id, createdAt, receipt }) => ({
        runId: id,
        createdAt,
        verified: !!receipt,
      })),
    )
  })
  const known = async (req: Request, res: Response) => {
    const run = await store.run(String(req.params.id))
    if (!run) res.status(404).json({ code: 'unknown_run' })
    return run
  }
  app.get('/v1/runs/:id', async (req, res) => {
    const run = await known(req, res)
    if (!run) return
    const events = await allEvents(run.id)
    res.json({
      runId: run.id,
      createdAt: run.createdAt,
      cursor: events.length,
      state: groundView(events),
    })
  })
  app.get('/v1/runs/:id/events', async (req, res) => {
    const run = await known(req, res)
    if (run) res.json(await allEvents(run.id))
  })
  app.get('/v1/runs/:id/receipt', async (req, res) => {
    const run = await known(req, res)
    if (!run) return
    if (run.receipt) res.json(run.receipt)
    else res.status(409).json({ code: 'not_verified' })
  })

  // Node-facing endpoints. A reply means the data is committed.
  app.post('/internal/v1/events', json, async (req, res) => {
    const { source, runId, events } = req.body ?? {}
    if (
      (source !== 'A' && source !== 'B') ||
      !Array.isArray(events) ||
      !events.length ||
      events.length > 256 ||
      !events.every((event) => isEvent(event, runId, source))
    )
      return void res.status(400).json({ code: 'invalid_batch' })
    if (!(await store.run(runId)))
      return void res.status(404).json({ code: 'unknown_run' })
    const added = await store.append(runId, events)
    count.received += added.length
    count.duplicate += events.length - added.length
    if (added.length) announce(runId)
    res.json({ committed: events.map((event) => event.eventId) })
  })
  app.get('/internal/v1/runs/:id/artifact', async (req, res) => {
    const run = await known(req, res)
    if (run) res.json({ offset: await store.offset(run.id) })
  })
  app.post(
    '/internal/v1/runs/:id/artifact',
    express.raw({ limit: '256kb' }),
    async (req, res) => {
      const run = await known(req, res)
      if (!run) return
      const offset = Number(req.query.offset)
      const total = Number(req.query.total)
      const digest = String(req.query.digest)
      const chunk: unknown = req.body
      if (
        !Buffer.isBuffer(chunk) ||
        !chunk.length ||
        !Number.isInteger(offset) ||
        !Number.isInteger(total) ||
        total > maxArtifact ||
        offset + chunk.length > total ||
        !/^[0-9a-f]{64}$/.test(digest)
      )
        return void res.status(400).json({ code: 'invalid_chunk' })
      const next = await store.addChunk(run.id, offset, chunk)
      if (next === null)
        return void res
          .status(409)
          .json({ code: 'wrong_offset', offset: await store.offset(run.id) })
      count.bytes += chunk.length
      await record(run.id, 'transfer.ack', {
        offset: next,
        total,
        from: String(req.query.source),
      })
      if (next === total) await verify(run.id, digest)
      res.json({ offset: next })
    },
  )
  /** Accept the result only if its bytes match and every tile is accounted for. */
  async function verify(runId: string, digest: string) {
    const data = await store.artifact(runId)
    const sha256 = createHash('sha256').update(data).digest('hex')
    if (sha256 !== digest) {
      count.failed++
      await store.clearArtifact(runId)
      return record(runId, 'verification.finished', { ok: false, sha256 })
    }
    // Bytes can arrive before the last buffered events. Wait for the history.
    const finish = async () => {
      const view = groundView(await allEvents(runId))
      const owners = Array.from(view.tileOwners)
      if (owners.length < tiles || owners.includes(undefined as never))
        return false
      const receipt: Receipt = {
        runId,
        sha256,
        bytes: data.length,
        tiles: owners.length,
        tilesByOwner: {
          A: owners.filter((o) => o === 'A').length,
          B: owners.filter((o) => o === 'B').length,
        },
        finalOwner: view.owner ?? 'ground',
        finalEpoch: view.epoch,
        verifiedAt: new Date().toISOString(),
      }
      await store.saveReceipt(receipt)
      count.verified++
      await record(runId, 'verification.finished', { ok: true, sha256 })
      return true
    }
    if (await finish()) return
    let busy = false
    const retry = async () => {
      if (busy) return
      busy = true
      if (await finish()) unwatch(runId, retry)
      busy = false
    }
    watch(runId, retry)
  }
  function watch(runId: string, notify: () => void) {
    const set = watchers.get(runId) ?? new Set()
    watchers.set(runId, set.add(notify))
  }
  function unwatch(runId: string, notify: () => void) {
    const set = watchers.get(runId)
    set?.delete(notify)
    if (!set?.size) watchers.delete(runId)
  }

  // Lab controls change the emulated links or crash a node. Local use only.
  app.use('/lab', json, async (req, res) => {
    if (!lab) return void res.status(404).json({ code: 'lab_disabled' })
    const reply = await fetch(lab + req.url, {
      method: req.method,
      headers: { 'content-type': 'application/json' },
      body: req.method === 'GET' ? undefined : JSON.stringify(req.body ?? {}),
      signal: AbortSignal.timeout(5000),
    }).catch(() => null)
    if (!reply) return void res.status(502).json({ code: 'lab_unreachable' })
    res
      .status(reply.status)
      .type('json')
      .send(await reply.text())
  })

  if (site && existsSync(join(site, 'index.html'))) {
    // Tell the page that a live cluster is behind this origin.
    const html = readFileSync(join(site, 'index.html'), 'utf8').replace(
      '</head>',
      '<meta name="relay-live" content="1"></head>',
    )
    app.get(
      ['/', '/evidence', '/runs/:id'],
      (_, res) => void res.type('html').send(html),
    )
    app.use(express.static(site, { index: false }))
  }
  app.use((_, res) => void res.status(404).json({ code: 'not_found' }))
  app.use(
    (
      error: Error & { status?: number },
      _: Request,
      res: Response,
      next: (error: Error) => void,
    ) => {
      if (res.headersSent) return next(error)
      const status = error.status ?? 503
      if (status >= 500) console.error(error.message)
      res
        .status(status)
        .json({ code: status < 500 ? 'invalid_request' : 'unavailable' })
    },
  )

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    const url = new URL(req.url ?? '/', 'http://gateway')
    const id = /^\/v1\/runs\/([\w-]+)\/events$/.exec(url.pathname)?.[1]
    const after = Number(url.searchParams.get('after') ?? 0)
    const run =
      id && !foreign(req.headers) ? await store.run(id).catch(() => null) : null
    if (!run || !Number.isInteger(after) || after < 0)
      return void socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
    sockets.handleUpgrade(req, socket, head, (client) =>
      stream(client, run.id, after),
    )
  })
  function stream(client: WebSocket, runId: string, after: number) {
    let cursor = after
    let running = false
    let again = false
    const send = (message: object) => client.send(JSON.stringify(message))
    // Always read from the store, so a slow client never misses an event.
    const pump = async () => {
      again = true
      if (running) return
      running = true
      try {
        while (again && client.readyState === client.OPEN) {
          again = false
          const events = await store.events(runId, cursor, page)
          if (!events.length) continue
          cursor = events[events.length - 1].cursor
          again = true
          await new Promise<void>((done) =>
            client.send(JSON.stringify({ type: 'events', events }), () =>
              done(),
            ),
          )
        }
      } catch {
        client.close(1011)
      } finally {
        running = false
      }
    }
    const heartbeat = setInterval(
      () => send({ type: 'heartbeat', cursor }),
      options.heartbeatMs ?? 5000,
    )
    client.on('error', () => client.terminate())
    client.on('close', () => {
      clearInterval(heartbeat)
      unwatch(runId, pump)
    })
    void store.events(runId, Math.max(0, after - 1), 1).then(
      (last) => {
        // This store never issued the client's cursor. Start over.
        if (after && last[0]?.cursor !== after) {
          cursor = 0
          send({ type: 'reset' })
        }
        watch(runId, pump)
        void pump()
      },
      () => client.close(1011),
    )
  }

  return {
    server,
    resume,
    async close() {
      closing = true
      sockets.clients.forEach((client) => client.close(1001))
      server.closeAllConnections()
      await new Promise((done) => server.close(done))
      await store.close()
    },
  }
}
