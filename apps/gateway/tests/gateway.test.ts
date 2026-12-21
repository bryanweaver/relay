import { createHash, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { WebSocket } from 'ws'
import {
  tiles,
  type NodeEvent,
  type StoredEvent,
} from '../../../packages/contracts/cluster'
import { createGateway } from '../server'
import { MemoryStore, PostgresStore, type Store } from '../store'

const database = process.env.TEST_DATABASE_URL
const stores: [string, () => Promise<Store>][] = [
  ['memory', async () => new MemoryStore()],
]
if (database) stores.push(['PostgreSQL', () => PostgresStore.connect(database)])

const listen = async (server: Server) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `127.0.0.1:${(server.address() as AddressInfo).port}`
}
let serial = 0
const event = (
  runId: string,
  kind: string,
  payload: NodeEvent['payload'],
  source: 'A' | 'B' = 'A',
): NodeEvent => ({
  v: 1,
  runId,
  eventId: `${runId}-${source}-${++serial}`,
  kind,
  source,
  observedAt: new Date().toISOString(),
  payload,
})

describe.each(stores)('gateway with %s storage', (_, connect) => {
  let gateway: ReturnType<typeof createGateway>
  let node: Server
  let host = ''
  let accepted: string[] = []
  let refuse = 0

  beforeEach(async () => {
    accepted = []
    refuse = 0
    node = createServer((req, res) => {
      let body = ''
      req.on('data', (part) => (body += part))
      req.on('end', () => {
        if (refuse-- > 0) return void res.writeHead(503).end()
        accepted.push(JSON.parse(body).runId)
        res.end('{}')
      })
    })
    const uplink = 'http://' + (await listen(node))
    gateway = createGateway({
      store: await connect(),
      uplink,
      heartbeatMs: 50,
      retryMs: 10,
    })
    host = await listen(gateway.server)
  })
  afterEach(async () => {
    await gateway.close()
    node.close()
  })

  const post = (path: string, body: object, headers = {}) =>
    fetch(`http://${host}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const submit = async (key: string = randomUUID()) => {
    const reply = await post(
      '/v1/runs',
      { scratchGb: 3 },
      { 'idempotency-key': key },
    )
    expect(reply.status).toBe(202)
    return (await reply.json()).runId as string
  }
  const deliver = (runId: string, events: NodeEvent[]) =>
    post('/internal/v1/events', { source: events[0].source, runId, events })
  const read = async (path: string) =>
    (await fetch(`http://${host}${path}`)).json()

  test('one request key makes one run, delivered once contact allows', async () => {
    refuse = 2
    const id = await submit('same-' + host)
    expect(await submit('same-' + host)).toBe(id)
    await expect.poll(() => accepted).toEqual([id])
    const changed = await post(
      '/v1/runs',
      { scratchGb: 2 },
      { 'idempotency-key': 'same-' + host },
    )
    expect(changed.status).toBe(409)
  })

  test('rejects missing keys, wrong types, quota and foreign pages', async () => {
    const key = { 'idempotency-key': randomUUID() }
    expect((await post('/v1/runs', { scratchGb: 3 })).status).toBe(400)
    expect((await post('/v1/runs', { scratchGb: '3' }, key)).status).toBe(400)
    expect((await post('/v1/runs', { scratchGb: 5 }, key)).status).toBe(422)
    const foreign = { ...key, origin: 'https://example.com' }
    expect((await post('/v1/runs', { scratchGb: 3 }, foreign)).status).toBe(403)
  })

  test('a batch sent twice is stored once with contiguous cursors', async () => {
    const id = await submit()
    const batch = [1, 2, 3].map((n) =>
      event(id, 'tiles.committed', { first: n, last: n, owner: 'A', epoch: 1 }),
    )
    await Promise.all([
      deliver(id, batch),
      deliver(id, batch),
      deliver(id, [event(id, 'sample', { headroomPct: 80 }, 'B')]),
    ])
    const events = (await read(`/v1/runs/${id}/events`)) as StoredEvent[]
    expect(events.map((e) => e.cursor)).toEqual([1, 2, 3, 4])
    const forged = event(id, 'verification.finished', { ok: true })
    expect((await deliver(id, [forged])).status).toBe(400)
  })

  test('a stream resumes after its cursor and resets an unknown one', async () => {
    const id = await submit()
    await deliver(id, [
      event(id, 'edge.ack', { owner: 'A', epoch: 1 }),
      event(id, 'sample', { headroomPct: 50 }),
    ])
    const open = (after: number) => {
      const seen: string[] = []
      const socket = new WebSocket(
        `ws://${host}/v1/runs/${id}/events?after=${after}`,
      )
      socket.on('message', (data) => {
        const message = JSON.parse(String(data))
        if (message.type === 'events')
          seen.push(...message.events.map((e: StoredEvent) => String(e.cursor)))
        else if (!seen.includes(message.type)) seen.push(message.type)
      })
      return { seen, socket }
    }
    const resumed = open(1)
    const unknown = open(99)
    await expect.poll(() => resumed.seen).toContain('2')
    await deliver(id, [event(id, 'sample', { headroomPct: 49 })])
    await expect.poll(() => resumed.seen).toContain('3')
    await expect.poll(() => resumed.seen).toContain('heartbeat')
    expect(resumed.seen).not.toContain('1')
    await expect.poll(() => unknown.seen).toContain('3')
    expect(unknown.seen.slice(0, 3)).toEqual(['reset', '1', '2'])
    resumed.socket.close()
    unknown.socket.close()
  })

  test('verifies only intact bytes with a complete history', async () => {
    const id = await submit()
    const data = Buffer.from('screened tiles'.repeat(100))
    const digest = createHash('sha256').update(data).digest('hex')
    const send = (from: number, to: number, body = data, hash = digest) =>
      fetch(
        `http://${host}/internal/v1/runs/${id}/artifact?offset=${from}&total=${data.length}&digest=${hash}&source=B`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: new Uint8Array(body.subarray(from, to)),
        },
      )
    const offset = async () =>
      (await read(`/internal/v1/runs/${id}/artifact`)).offset

    // Damaged bytes are discarded, and the node starts again from zero.
    await send(0, data.length, Buffer.alloc(data.length, 1))
    expect(await offset()).toBe(0)

    await send(0, 500)
    const repeat = await send(0, 500)
    expect(repeat.status).toBe(409)
    expect((await repeat.json()).offset).toBe(500)
    await send(500, data.length)
    const receipt = () => fetch(`http://${host}/v1/runs/${id}/receipt`)
    expect((await receipt()).status).toBe(409)

    const commit = (first: number, last: number, source: 'A' | 'B') =>
      deliver(id, [
        event(
          id,
          source === 'A' ? 'edge.ack' : 'owner.changed',
          { epoch: source === 'A' ? 1 : 2 },
          source,
        ),
        event(id, 'tiles.committed', { first, last, owner: source }, source),
      ])
    // B reports first. The gap must keep the run unverified.
    await commit(71, tiles, 'B')
    expect((await receipt()).status).toBe(409)
    await commit(1, 70, 'A')
    await expect.poll(async () => (await receipt()).status).toBe(200)
    expect(await (await receipt()).json()).toMatchObject({
      sha256: digest,
      tilesByOwner: { A: 70, B: 50 },
      finalOwner: 'B',
      finalEpoch: 2,
    })
  })
})
