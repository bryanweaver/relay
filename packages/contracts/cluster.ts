/** Shapes shared by the gateway, the link emulator and the browser. */
export const nodes = ['A', 'B'] as const
export type Source = 'A' | 'B' | 'ground'
export const tiles = 120

export type NodeEvent = {
  v: 1
  runId: string
  eventId: string
  kind: string
  source: Source
  observedAt: string
  payload: Record<string, unknown>
}
/** The cursor and receipt time are assigned when ground commits an event. */
export type StoredEvent = NodeEvent & { cursor: number; receivedAt: string }

export type Receipt = {
  runId: string
  sha256: string
  bytes: number
  tiles: number
  tilesByOwner: Record<'A' | 'B', number>
  finalOwner: Source
  finalEpoch: number
  verifiedAt: string
}

export type LinkState = {
  up: boolean
  latencyMs: number
  jitterMs: number
  lossPct: number
  kbps: number
}
export const linkNames = ['a', 'b', 'peer'] as const
/** ODC-A to ground, ODC-B to ground, and ODC-A to ODC-B. */
export type LinkName = (typeof linkNames)[number]
export type Conditions = Record<LinkName, LinkState>
export const profiles = {
  clear: 'Clear',
  degraded: 'Degraded',
  intermittent: 'Intermittent',
  'ground-outage': 'Ground outage',
  'peer-down': 'Peer link down',
  isolated: 'Everything down',
  orbit: 'Orbital geometry',
} as const
export type Profile = keyof typeof profiles
export const isProfile = (value: unknown): value is Profile =>
  typeof value === 'string' && Object.hasOwn(profiles, value)
export type LinkReport = {
  profile: Profile | 'custom'
  orbitSpeed: number
  conditions: Conditions
}
export type LinkChange = LinkReport & { at: string }

export type Recording = {
  v: 1
  scenario: string
  recordedAt: string
  environment: Record<string, string>
  startedAt: string
  events: StoredEvent[]
  links: LinkChange[]
  actions: { at: string; label: string }[]
  receipt: Receipt
}

type Heard = {
  heardAt: number
  observedAt: number
  power: number
  backlog: number
  role: string
}
export type ClusterView = {
  accepted: boolean
  owner: 'A' | 'B' | null
  epoch: number
  /** The owner of each confirmed tile, in order. */
  tileOwners: ('A' | 'B')[]
  heard: Partial<Record<'A' | 'B', Heard>>
  output: { bytes: number; digestHex: string } | null
  received: number
  verified: boolean | null
}

/** What ground knows at one instant: only events it had received by then. */
export function groundView(events: StoredEvent[], at = Infinity): ClusterView {
  const view: ClusterView = {
    accepted: false,
    owner: null,
    epoch: 0,
    tileOwners: [],
    heard: {},
    output: null,
    received: 0,
    verified: null,
  }
  for (const event of events) {
    const receivedAt = Date.parse(event.receivedAt)
    if (receivedAt > at) continue
    const p = event.payload
    const source = event.source
    const epoch = Number(p.epoch ?? 0)
    if (source !== 'ground') {
      const last = view.heard[source]
      view.heard[source] = {
        heardAt: receivedAt,
        observedAt: Date.parse(event.observedAt),
        power: Number(p.headroomPct ?? last?.power ?? NaN),
        backlog: Number(p.backlog ?? last?.backlog ?? 0),
        role: String(p.role ?? last?.role ?? ''),
      }
    }
    if (event.kind === 'edge.ack') view.accepted = true
    // Batches from two nodes interleave. A late epoch 1 event is not news.
    if (
      (event.kind === 'edge.ack' || event.kind === 'owner.changed') &&
      epoch > view.epoch
    ) {
      view.epoch = epoch
      view.owner = source as 'A' | 'B'
    }
    if (event.kind === 'tiles.committed')
      for (let id = Number(p.first); id <= Number(p.last); id++)
        view.tileOwners[id - 1] = p.owner as 'A' | 'B'
    if (event.kind === 'output.ready')
      view.output = {
        bytes: Number(p.bytes),
        digestHex: String(p.digestHex),
      }
    if (event.kind === 'transfer.ack') view.received = Number(p.offset)
    if (event.kind === 'verification.finished') view.verified = p.ok === true
  }
  return view
}
