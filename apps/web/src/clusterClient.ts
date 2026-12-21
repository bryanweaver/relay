import type {
  Profile,
  Recording,
  StoredEvent,
} from '../../../packages/contracts/cluster'

/** Set when the gateway itself served this page. */
export const isLive = () => !!document.querySelector('meta[name=relay-live]')

export const loadRecording = async (): Promise<Recording> => {
  const reply = await fetch(import.meta.env.BASE_URL + 'cluster-run.json')
  if (!reply.ok) throw Error('Recording unavailable')
  return reply.json()
}

async function send(method: string, path: string, body: object) {
  const reply = await fetch(path, {
    method,
    headers: {
      'content-type': 'application/json',
      'idempotency-key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  })
  if (!reply.ok) throw Error(`The cluster answered ${reply.status}`)
  return reply.json()
}
export const lab = {
  profile: (profile: Profile) => send('PUT', '/lab/conditions', { profile }),
  custom: (conditions: object) =>
    send('PUT', '/lab/conditions', { conditions }),
  crash: (node: 'A' | 'B') => send('POST', '/lab/crash/' + node, {}),
}
export const startRun = async (): Promise<string> =>
  (await send('POST', '/v1/runs', { scratchGb: 3 })).runId

const staleMs = 15_000
/**
 * Follow one run. Reconnects from the last cursor it saw, so a dropped
 * connection neither loses nor repeats an event.
 */
export function followRun(
  runId: string,
  onEvents: (events: StoredEvent[], reset: boolean) => void,
  onState: (connected: boolean) => void,
) {
  let cursor = 0
  let attempt = 0
  let closed = false
  let socket: WebSocket
  let timer = 0
  const alive = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => socket.close(), staleMs)
  }
  const open = () => {
    const url = new URL(
      `/v1/runs/${runId}/events?after=${cursor}`,
      location.href,
    )
    url.protocol = url.protocol.replace('http', 'ws')
    socket = new WebSocket(url)
    alive()
    socket.onopen = () => {
      onState(true)
      alive()
    }
    socket.onmessage = ({ data }) => {
      alive()
      attempt = 0
      const message = JSON.parse(data)
      if (message.type === 'reset') {
        cursor = 0
        onEvents([], true)
      }
      if (message.type !== 'events') return
      const fresh = (message.events as StoredEvent[]).filter(
        (event) => event.cursor > cursor,
      )
      if (!fresh.length) return
      cursor = fresh[fresh.length - 1].cursor
      onEvents(fresh, false)
    }
    socket.onclose = () => {
      clearTimeout(timer)
      if (closed) return
      onState(false)
      const wait = Math.min(30_000, 1000 * 2 ** attempt++)
      timer = window.setTimeout(open, wait * (0.5 + Math.random() / 2))
    }
  }
  open()
  return () => {
    closed = true
    clearTimeout(timer)
    socket.close()
  }
}

/** Plain-language description of an event, or null for routine ones. */
export function describe(event: StoredEvent): string | null {
  const p = event.payload
  const node = 'ODC-' + event.source
  switch (event.kind) {
    case 'edge.ack':
      return `${node} accepted the workload`
    case 'ground.contact':
      return p.up ? `${node} reached ground again` : `${node} lost ground`
    case 'migration.requested':
      return `${node} asked to hand off at ${Math.round(Number(p.headroomPct))}% power`
    case 'migration.deferred':
      return `Handoff deferred: ${String(p.reason).toLowerCase()}`
    case 'owner.changed':
      return `${node} took ownership after tile ${p.throughTile}`
    case 'node.restarted':
      return `${node} restarted and resumed after tile ${p.resumedAfterTile}`
    case 'output.ready':
      return `${node} finished all 120 tiles`
    case 'verification.finished':
      return p.ok
        ? 'Ground verified the result'
        : 'Ground rejected a damaged result'
    default:
      return null
  }
}

/** Merge link history into spans when ground could not be reached. */
export function outages(
  links: Recording['links'],
  name: 'a' | 'b' | 'peer',
  end: number,
) {
  const spans: [number, number][] = []
  let from: number | null = null
  for (const change of links) {
    const at = Date.parse(change.at)
    if (!change.conditions[name].up) from ??= at
    else if (from !== null) {
      spans.push([from, at])
      from = null
    }
  }
  if (from !== null) spans.push([from, end])
  return spans
}
