import {
  clampTime,
  validateSpec,
  type NodeId,
  type RunSpec,
  type Scenario,
} from '../contracts'

const MB = 1_000_000
const artifact = '{"tiles":[50,100,120]}'
export const outputBytes = 48 * MB
const verificationTime = 51
export const rate = 8 * MB
const tiles = [50, 100, 120]
type Commit = { id: number; owner: NodeId; epoch: number; t: number }
type Event = {
  id: string
  kind: string
  source: string
  title: string
  detail: string
  observed: number
  received: number
}
type Hashes = {
  expected: string
  received: string
  corrupt: string
  size: number
}
export async function integrity(): Promise<Hashes | null> {
  try {
    const encoder = new TextEncoder()
    const original = encoder.encode(artifact)
    const received = encoder.encode(
      JSON.stringify({
        tiles: Array.from({ length: 120 }, (_, i) => i + 1).filter(
          (i) => i % 50 === 0 || i === 120,
        ),
      }),
    )
    const corrupt = received.slice()
    corrupt[0] ^= 1
    const hash = async (data: Uint8Array<ArrayBuffer>) =>
      Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
        (b) => b.toString(16).padStart(2, '0'),
      ).join('')
    const [expected, actual, damaged] = await Promise.all([
      hash(original),
      hash(received),
      hash(corrupt),
    ])
    return {
      expected,
      received: actual,
      corrupt: damaged,
      size: received.length,
    }
  } catch {
    return null
  }
}
export function acknowledge(current: number, cumulative: number) {
  return Math.max(current, Math.min(outputBytes, cumulative))
}
export function feasibility(
  t: number,
  remaining: number,
  bytesPerSecond: number | null,
) {
  const seconds = Math.max(0, 70 - t)
  const capacity = bytesPerSecond === null ? null : seconds * bytesPerSecond
  return {
    seconds,
    capacity,
    margin: capacity === null ? null : capacity - remaining,
  }
}
export function recording(id: string, spec: RunSpec) {
  validateSpec(spec)
  const { scenario, scratchGB } = spec
  const commits: Commit[] = []
  const events: Event[] = []
  const ticks = []
  let owner: NodeId = 'A',
    epoch = 1,
    staged = false,
    bytes = 0
  function event(
    t: number,
    kind: string,
    source: string,
    title: string,
    detail: string,
    received = t,
  ) {
    events.push({
      id: `${id}-${source}-${t}-${kind}`,
      kind,
      source,
      title,
      detail,
      observed: t,
      received,
    })
  }
  for (let t = 0; t <= 55; t++) {
    // The reference pass has both ground routes and a peer route at every
    // tick (verified in network.test.ts). Apply only the scripted outages
    // here. The renderer propagates the requested instant on demand.
    const ground = t < 13 || (t >= 40 && !(t >= 43 && t <= 45))
    const peer = scenario !== 'peer-down' || t < 13 || t >= 40
    if (t === 0) {
      event(
        t,
        'run.accepted',
        'Ground',
        'Run accepted',
        'Screening v1 · 120 onboard imagery tiles.',
      )
      event(
        t,
        'edge.ack',
        'A',
        'Run acknowledged',
        'ODC-A accepted ownership at epoch 1.',
      )
    }
    if (t === 8)
      event(
        t,
        'checkpoint',
        'A',
        'Processing confirmed',
        'ODC-A reported 32 of 120 tiles committed.',
      )
    if (t === 12)
      event(
        t,
        'checkpoint',
        'A',
        'Last pre-outage sample',
        '48 tiles confirmed on ODC-A.',
      )
    if (t === 13)
      event(
        t,
        'link.changed',
        'Ground',
        'Ground contact lost',
        'Orbital observations stop updating.',
      )
    if (t === 18)
      event(
        t,
        'migration.requested',
        'A',
        'Power policy triggered',
        'ODC-A dropped below 20% headroom.',
        40,
      )
    if (
      t === 20 &&
      staged &&
      peer &&
      owner === 'A' &&
      epoch === 1 &&
      commits.at(-1)?.id === 76
    ) {
      owner = 'B'
      epoch = 2
      event(
        t,
        'owner.changed',
        'B',
        'Workload handed to ODC-B',
        'Epoch 2 starts at tile 77 after a committed checkpoint at tile 76.',
        40,
      )
    }
    if (t > 0 && t <= 30) {
      for (let i = 0; i < 4; i++)
        commits.push({ id: commits.length + 1, t, owner, epoch })
    }
    if (t === 19) {
      staged = peer
      if (staged)
        event(
          t,
          'checkpoint.staged',
          'B',
          'Checkpoint staged',
          'ODC-B staged through tile 76.',
          40,
        )
      else
        event(
          t,
          'migration.deferred',
          'A',
          'Handoff deferred',
          'Peer unavailable. ODC-A retained ownership.',
          40,
        )
    }
    if (t === 30)
      event(
        t,
        'output.ready',
        owner,
        'Screening completed',
        '120 tiles committed. 48 MB buffered for delivery.',
        40,
      )
    if (t === 40)
      event(
        t,
        'link.changed',
        'Ground',
        'Ground contact restored',
        'Backlog and current snapshot reconciled together.',
      )
    if (t === 43)
      event(
        t,
        'link.changed',
        'Ground',
        'Downlink paused',
        'The acknowledged offset remains 16 MB.',
      )
    if (t === 46)
      event(
        t,
        'link.changed',
        'Ground',
        'Downlink resumed',
        'Resuming from 16 MB acknowledged.',
      )
    if (t === 41 || t === 42 || (t >= 47 && t <= 50)) {
      bytes = acknowledge(bytes, bytes + rate)
      event(
        t,
        'transfer.ack',
        'Ground',
        t === 50 ? 'Artifact received' : 'Transfer acknowledged',
        `${bytes / MB} MB confirmed cumulatively.`,
      )
    }
    ticks.push({
      ground,
      peer,
      owner,
      epoch,
      completed: commits.length,
      bytes,
      nodes: (['A', 'B'] as const).map((node) => ({
        node,
        power: node === 'A' ? Math.max(12, 55 - 2 * t) : 65,
        freeMB:
          4000 -
          (t < 51 && (node === owner || (t === 19 && staged && node === 'B'))
            ? scratchGB * 1000
            : 0),
      })),
    })
  }
  return { id, scenario, scratchGB, commits, events, ticks }
}
export function continuity(commits: Commit[], scenario: Scenario) {
  const ids = new Set(commits.map((c) => c.id))
  const missing = Array.from({ length: 120 }, (_, i) => i + 1).filter(
    (id) => !ids.has(id),
  )
  const valid =
    commits.length === 120 &&
    ids.size === 120 &&
    commits.every((c, i) => {
      const migrated = scenario !== 'peer-down' && i >= 76
      return (
        c.id === i + 1 &&
        c.t === Math.floor(i / 4) + 1 &&
        c.owner === (migrated ? 'B' : 'A') &&
        c.epoch === (migrated ? 2 : 1)
      )
    })
  return { valid, missing }
}
export function project(
  run: ReturnType<typeof recording>,
  time: number,
  hashes: Hashes | null,
) {
  const t = clampTime(time)
  const tick = run.ticks[t]
  const last = tick.ground ? t : t < 40 ? 12 : 42
  const observed = run.ticks[last]
  const digest = run.scenario === 'corrupt' ? hashes?.corrupt : hashes?.received
  const verification =
    t < 50
      ? 'waiting'
      : t === 50
        ? 'pending'
        : !digest
          ? 'unverified'
          : digest === hashes?.expected
            ? 'verified'
            : 'failed'
  const receipt =
    verification === 'verified' && hashes
      ? {
          runId: run.id,
          scenario: run.scenario,
          digestHex: digest!,
          artifactBytes: hashes.size,
          modeledBytes: outputBytes,
          tileIds: tiles,
          verifiedAt: '2026-01-01T00:00:51Z',
        }
      : undefined
  const events = run.events.filter((e) => e.received <= t)
  if (t >= verificationTime)
    events.push({
      id: `${run.id}-Ground-51-verification.finished`,
      kind: 'verification.finished',
      source: 'Ground',
      title:
        verification === 'verified'
          ? 'Fixture integrity verified'
          : verification === 'failed'
            ? 'Integrity check failed'
            : 'Integrity unverified',
      detail:
        verification === 'verified'
          ? 'Received SHA-256 matches trusted fixture.'
          : verification === 'failed'
            ? 'Received SHA-256 differs from trusted fixture.'
            : 'SHA-256 unavailable in this browser.',
      observed: 51,
      received: 51,
    })
  const history = run.ticks.slice(0, t + 1).map((sample, i) => ({
    t: i,
    nodes:
      sample.ground || (t >= 40 && i < 40) || (t >= 46 && i < 46)
        ? sample.nodes
        : null,
  }))
  return {
    t,
    id: run.id,
    scenario: run.scenario,
    scratchGB: run.scratchGB,
    ground: tick.ground,
    peer: tick.ground ? observed.peer : null,
    lastPeer: observed.peer,
    last,
    age: t - last,
    owner: tick.ground ? observed.owner : null,
    lastOwner: observed.owner,
    epoch: observed.epoch,
    completed: observed.completed,
    bytes: tick.bytes,
    nodes: observed.nodes,
    history,
    events,
    verification,
    receipt,
    truth:
      t >= 40
        ? {
            ...continuity(run.commits, run.scenario),
            commits: run.commits,
            events: events.filter((e) => e.received !== e.observed),
          }
        : undefined,
    contact:
      t >= 40
        ? feasibility(t, outputBytes - tick.bytes, rate)
        : feasibility(t, outputBytes, null),
  }
}
export type Projection = ReturnType<typeof project>
export type Transfer = {
  kind: 'downlink' | 'checkpoint'
  from: NodeId
  observed: number
}
/** Data movement that Ground learned about on this tick, if any. Derived from
 * received events, so it cannot reveal a transfer during an outage. */
export function transfer(p: Projection): Transfer | null {
  for (const event of p.events) {
    if (event.received !== p.t) continue
    if (event.kind === 'transfer.ack')
      return { kind: 'downlink', from: p.lastOwner, observed: event.observed }
    if (event.kind === 'checkpoint.staged')
      return { kind: 'checkpoint', from: 'A', observed: event.observed }
  }
  return null
}
export function createAdapter(hashes: Hashes | null) {
  const runs = new Map([
    ['042', recording('042', { scenario: 'nominal', scratchGB: 3 })],
  ])
  const requests = new Map<string, { id: string; spec: RunSpec }>()
  const restoredId = /^r([1-4])-[0-9a-f-]{1,36}$/
  const listeners = new Set<() => void>()
  let active = runs.get('042')!,
    current = project(active, 8, hashes)
  // Bounded to the 56 ticks of just the active run and scenario.
  const snapshots: Projection[] = []
  snapshots[current.t] = current
  function publish(t: number) {
    const time = clampTime(t)
    current = snapshots[time] ??= project(active, time, hashes)
    for (const listener of listeners) listener()
  }
  return {
    createRun(key: string, spec: RunSpec) {
      validateSpec(spec)
      const prior = requests.get(key)
      if (prior) {
        if (
          prior.spec.scenario !== spec.scenario ||
          prior.spec.scratchGB !== spec.scratchGB
        )
          throw Error('Request key already used with different settings.')
        return prior.id
      }
      const id =
        'r' +
        spec.scratchGB +
        '-' +
        (globalThis.crypto?.randomUUID?.() ?? (requests.size + 1).toString(16))
      runs.set(id, recording(id, spec))
      requests.set(key, { id, spec: { ...spec } })
      return id
    },
    hasRun: (id: string) => runs.has(id) || restoredId.test(id),
    load(id: string, scenario: Scenario, t: number) {
      const runId = runs.has(id) || restoredId.test(id) ? id : '042'
      if (active.id !== runId || active.scenario !== scenario) {
        const found = runs.get(runId)
        active =
          found?.scenario === scenario
            ? found
            : recording(runId, {
                scenario,
                scratchGB: found?.scratchGB ?? Number(runId[1]),
              })
        snapshots.length = 0
      }
      publish(t)
    },
    seek: publish,
    snapshot: () => current,
    nextGroundReport() {
      if (current.t >= verificationTime) return undefined
      return active.events.reduce(
        (next, event) =>
          event.received > current.t ? Math.min(next, event.received) : next,
        verificationTime,
      )
    },
    receipt: () => current.receipt,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
