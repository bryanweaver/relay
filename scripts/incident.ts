/** Disturb a running cluster on a schedule, then check that no work was lost. */
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import {
  tiles,
  type LinkChange,
  type Receipt,
  type Recording,
  type StoredEvent,
} from '../packages/contracts/cluster'

const { values } = parseArgs({
  options: {
    scenario: { type: 'string', default: 'recovery' },
    gateway: { type: 'string', default: 'http://127.0.0.1:8080' },
    out: { type: 'string' },
    /** Prints the digest of an undisturbed run. RUN is replaced by its ID. */
    reference: { type: 'string' },
    /** Replaces the default lab crash of ODC-B. */
    'crash-command': { type: 'string' },
    environment: { type: 'string', multiple: true, default: [] },
  },
})
const base = values.gateway
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
async function call<T>(method: string, path: string, body?: object) {
  const reply = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: body && JSON.stringify(body),
  })
  if (!reply.ok) throw Error(`${method} ${path}: ${reply.status}`)
  return (await reply.json()) as T
}
const conditions = (profile: string) =>
  call('PUT', '/lab/conditions', { profile })

type Step = { at: number; label: string; run: () => unknown }
type Scenario = {
  start: string
  steps: Step[]
  check: (receipt: Receipt, events: StoredEvent[]) => void
}
const cut = 12
const back = 48
const scenarios: Record<string, Scenario> = {
  /** Ground goes away, A hands off, B crashes and restarts, ground returns. */
  recovery: {
    start: 'clear',
    steps: [
      {
        at: cut,
        label: 'Ground contact cut',
        run: () => conditions('ground-outage'),
      },
      {
        at: 26,
        label: 'ODC-B killed',
        run: () =>
          values['crash-command']
            ? execSync(values['crash-command'], { stdio: 'inherit' })
            : call('POST', '/lab/crash/B', {}),
      },
      {
        at: back,
        label: 'Ground contact restored',
        run: () => conditions('clear'),
      },
    ],
    check(receipt, events) {
      assert.ok(receipt.tilesByOwner.A > 0 && receipt.tilesByOwner.B > 0)
      assert.equal(receipt.finalOwner, 'B')
      assert.equal(receipt.finalEpoch, 2)
      const start = Date.parse(events[0].receivedAt)
      const from = start + (cut + 3) * 1000
      const to = start + (back - 3) * 1000
      const within = (time: string) =>
        Date.parse(time) > from && Date.parse(time) < to
      const unseen = events.filter((event) => within(event.observedAt))
      assert.ok(unseen.length > 20, 'Nodes should keep working while cut off')
      assert.ok(
        !events.some((event) => within(event.receivedAt)),
        'Ground should hear nothing during the outage',
      )
      const restart = events.find((event) => event.kind === 'node.restarted')
      assert.equal(restart?.source, 'B')
    },
  },
  /** The peer link is down when A runs low on power, so A must finish alone. */
  'peer-down': {
    start: 'peer-down',
    steps: [],
    check(receipt, events) {
      assert.equal(receipt.tilesByOwner.A, tiles)
      assert.equal(receipt.finalEpoch, 1)
      assert.ok(events.some((event) => event.kind === 'migration.deferred'))
    },
  },
  /** High delay, jitter and loss on every link, but always connected. */
  degraded: {
    start: 'degraded',
    steps: [],
    check(receipt) {
      assert.equal(receipt.finalOwner, 'B')
      assert.equal(receipt.finalEpoch, 2)
    },
  },
}

const scenario = scenarios[values.scenario]
if (!scenario) throw Error('Scenarios: ' + Object.keys(scenarios).join(', '))
await conditions(scenario.start)
await sleep(2500) // let the nodes notice the new conditions
const { runId } = await call<{ runId: string }>('POST', '/v1/runs', {
  scratchGb: 3,
})
const started = Date.now()
const clock = () =>
  `T+${String(Math.round((Date.now() - started) / 1000)).padStart(2, '0')}`
console.log(`${clock()} Run ${runId} submitted, scenario ${values.scenario}`)
const actions: Recording['actions'] = []
for (const step of scenario.steps) {
  await sleep(started + step.at * 1000 - Date.now())
  actions.push({ at: new Date().toISOString(), label: step.label })
  console.log(`${clock()} ${step.label}`)
  await step.run()
}
let receipt: Receipt | undefined
while (!receipt) {
  if (Date.now() - started > 150_000) {
    console.error(await call('GET', `/v1/runs/${runId}`))
    throw Error('The run was not verified within 150 seconds')
  }
  await sleep(500)
  receipt = await call<Receipt>('GET', `/v1/runs/${runId}/receipt`).catch(
    () => undefined,
  )
}
await conditions('clear')
await sleep(1500) // include the final reports
const events = await call<StoredEvent[]>('GET', `/v1/runs/${runId}/events`)

// True in every scenario, whatever was disturbed.
const committed = events
  .filter((event) => event.kind === 'tiles.committed')
  .map((event) => Number(event.payload.first))
assert.deepEqual(
  committed.toSorted((a, b) => a - b),
  Array.from({ length: tiles }, (_, i) => i + 1),
  'Every tile should be committed exactly once',
)
events.forEach((event, i) => assert.equal(event.cursor, i + 1))
assert.equal(new Set(events.map((event) => event.eventId)).size, events.length)
if (values.reference) {
  const command = values.reference.replace('RUN', runId)
  const expected = execSync(command, { encoding: 'utf8' }).trim()
  assert.equal(receipt.sha256, expected, 'Output should match a quiet run')
}
scenario.check(receipt, events)
console.log(
  `${clock()} Passed. ODC-A ${receipt.tilesByOwner.A} tiles, ODC-B ${receipt.tilesByOwner.B}, epoch ${receipt.finalEpoch}, sha256 ${receipt.sha256.slice(0, 12)}${values.reference ? ', same as a quiet run' : ''}`,
)
if (values.out) {
  const history = await call<LinkChange[]>('GET', '/lab/history')
  const from = events[0].receivedAt
  const first = history.findLastIndex((change) => change.at <= from)
  const last = events[events.length - 1].receivedAt
  const recording: Recording = {
    v: 1,
    scenario: values.scenario,
    recordedAt: new Date().toISOString(),
    environment: Object.fromEntries(
      values.environment.map((pair) => {
        const at = pair.indexOf('=')
        return [pair.slice(0, at), pair.slice(at + 1)]
      }),
    ),
    startedAt: new Date(started).toISOString(),
    events,
    links: history
      .slice(Math.max(0, first))
      .filter((change) => change.at <= last),
    actions,
    receipt,
  }
  writeFileSync(values.out, JSON.stringify(recording))
  console.log('Wrote ' + values.out)
}
