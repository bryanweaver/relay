import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Pause, Play, Power, RotateCcw } from 'lucide-react'
import {
  groundView,
  linkNames,
  profiles,
  tiles,
  type LinkChange,
  type LinkReport,
  type Profile,
  type Receipt,
  type Recording,
  type StoredEvent,
} from '../../../packages/contracts/cluster'
import { Status } from './Controls'
import { Timeline } from './Timeline'
import {
  describe,
  followRun,
  isLive,
  lab,
  loadRecording,
  startRun,
} from './clusterClient'
import { stamp } from '../../../packages/contracts'
import './cluster.css'

const seconds = (ms: number) => `${Math.max(0, Math.round(ms / 1000))} s`
const mark = (ms: number) => stamp(Math.max(0, Math.round(ms / 1000)))
const megabytes = (bytes: number) => (bytes / 1e6).toFixed(2)

type Shown = {
  events: StoredEvent[]
  links: LinkChange[]
  actions: Recording['actions']
  start: number
  end: number
  at: number
  receipt: Receipt | null
}

/** The parts that a live run and a recording have in common. */
function Run({ events, links, actions, start, end, at, receipt }: Shown) {
  const view = useMemo(() => groundView(events, at), [events, at])
  const link = links.findLast((change) => Date.parse(change.at) <= at)
  const contact = link ? link.conditions.a.up || link.conditions.b.up : true
  const done = view.tileOwners.filter(Boolean).length
  const log = [
    ...events
      .filter((event) => Date.parse(event.receivedAt) <= at)
      .flatMap((event) => {
        const text = describe(event)
        const observed = Date.parse(event.observedAt)
        const received = Date.parse(event.receivedAt)
        return text
          ? [
              {
                key: event.eventId,
                text,
                time: received,
                observed,
                test: false,
              },
            ]
          : []
      }),
    ...actions.flatMap((action) => {
      const time = Date.parse(action.at)
      const row = { key: action.at, text: action.label, time, observed: time }
      return time <= at ? [{ ...row, test: true }] : []
    }),
  ].sort(
    // Reports that arrive together read best in the order they happened.
    (a, b) =>
      Math.round(b.time / 1000) - Math.round(a.time / 1000) ||
      b.observed - a.observed,
  )
  return (
    <>
      <section className="panel cluster-nodes" aria-label="What ground knows">
        {(['A', 'B'] as const).map((id) => {
          const heard = view.heard[id]
          const age = heard ? at - heard.heardAt : 0
          return (
            <article key={id} className={'cluster-node node-' + id}>
              <header>
                <h2>ODC-{id}</h2>
                {view.owner === id && (
                  <span className="cluster-owner">
                    {contact ? 'Owner' : 'Last known owner'}
                  </span>
                )}
              </header>
              <dl>
                <div>
                  <dt>Power</dt>
                  <dd>
                    {heard && Number.isFinite(heard.power)
                      ? Math.round(heard.power) + '%'
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt>Unsent events</dt>
                  <dd>{heard ? heard.backlog : '—'}</dd>
                </div>
                <div>
                  <dt>Last heard</dt>
                  <dd className={age > 5000 && !view.verified ? 'amber' : ''}>
                    {heard ? seconds(age) + ' ago' : 'Not yet'}
                  </dd>
                </div>
              </dl>
            </article>
          )
        })}
        <article className="cluster-node">
          <header>
            <h2>Ground</h2>
            <Status tone={contact ? 'mint' : 'amber'}>
              {contact ? 'In contact' : 'No contact'}
            </Status>
          </header>
          <dl>
            <div>
              <dt>Tiles confirmed</dt>
              <dd>
                {done} / {tiles}
              </dd>
            </div>
            <div>
              <dt>Result received</dt>
              <dd>
                {megabytes(view.received)}
                {view.output && ` / ${megabytes(view.output.bytes)}`} MB
              </dd>
            </div>
            <div>
              <dt>Verified</dt>
              <dd className={view.verified ? 'mint' : ''}>
                {view.verified ? 'Yes' : view.verified === false ? 'No' : '—'}
              </dd>
            </div>
          </dl>
        </article>
      </section>
      <section className="panel cluster-work">
        <header>
          <h2>Confirmed tiles by owner</h2>
          <p className="cluster-key">
            <span className="node-A">ODC-A</span>
            <span className="node-B">ODC-B</span>
          </p>
        </header>
        <div
          className="cluster-tiles"
          role="img"
          aria-label={`${done} of ${tiles} tiles confirmed`}
        >
          {Array.from({ length: tiles }, (_, i) => (
            <i
              key={i}
              className={view.tileOwners[i] && 'node-' + view.tileOwners[i]}
            />
          ))}
        </div>
        <header>
          <h2>When it happened, and when ground found out</h2>
          <p className="cluster-key">
            <span className="result">Result data received</span>
          </p>
        </header>
        <Timeline
          {...{ events, links, actions, start, end }}
          at={Math.min(at, end)}
        />
      </section>
      <div className="cluster-columns">
        <section className="panel cluster-log">
          <h2>Events</h2>
          <ol>
            {log.map((row) => (
              <li key={row.key} className={row.test ? 'test' : ''}>
                <time>{mark(row.time - start)}</time>
                <span>
                  {row.text}
                  {row.test && <small>Test action</small>}
                  {row.time - row.observed > 2000 && (
                    <small>
                      Happened at {mark(row.observed - start)}, reported{' '}
                      {seconds(row.time - row.observed)} later
                    </small>
                  )}
                </span>
              </li>
            ))}
          </ol>
          {!log.length && <p className="subtitle">Nothing received yet.</p>}
        </section>
        <section className="panel cluster-receipt">
          <h2>Receipt</h2>
          {receipt && view.verified ? (
            <>
              <p className="mint">
                <CheckCircle2 size={17} /> SHA-256 matches and every tile is
                accounted for
              </p>
              <dl>
                <div>
                  <dt>Run</dt>
                  <dd>{receipt.runId}</dd>
                </div>
                <div>
                  <dt>Tiles</dt>
                  <dd>
                    {receipt.tilesByOwner.A} on ODC-A, {receipt.tilesByOwner.B}{' '}
                    on ODC-B
                  </dd>
                </div>
                <div>
                  <dt>Result</dt>
                  <dd>{megabytes(receipt.bytes)} MB</dd>
                </div>
                <div>
                  <dt>SHA-256</dt>
                  <dd className="hash">{receipt.sha256}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="subtitle">
              Issued once ground has every byte and every report.
            </p>
          )}
        </section>
      </div>
    </>
  )
}

function Recorded() {
  const [data, setData] = useState<Recording | null>(null)
  const [failed, setFailed] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(4)
  useEffect(() => {
    loadRecording().then(setData, () => setFailed(true))
  }, [])
  const start = data ? Date.parse(data.startedAt) : 0
  const length = data
    ? Date.parse(data.events[data.events.length - 1].receivedAt) - start
    : 0
  // The slider moves in quarter seconds and can stop just short of the end.
  const finished = elapsed > length - 250
  const running = playing && !finished
  useEffect(() => {
    if (!running) return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const step = (now - last) * speed
      last = now
      setElapsed((value) => Math.min(length, value + step))
    }, 100)
    return () => clearInterval(timer)
  }, [running, speed, length])
  if (failed)
    return <p className="panel cluster-note">The recording did not load.</p>
  if (!data) return <p className="panel cluster-note">Loading recording…</p>
  const { commit, url } = data.environment
  return (
    <>
      <div className="panel cluster-bar">
        <button
          className="primary"
          onClick={() => {
            if (finished) setElapsed(0)
            setPlaying(finished || !playing)
          }}
        >
          {running ? (
            <Pause size={16} />
          ) : finished ? (
            <RotateCcw size={16} />
          ) : (
            <Play size={16} />
          )}
          {running ? 'Pause' : finished ? 'Replay' : 'Play'}
        </button>
        <input
          type="range"
          aria-label="Recording time"
          aria-valuetext={seconds(elapsed)}
          min={0}
          max={length}
          step={250}
          value={elapsed}
          onChange={(e) => {
            setPlaying(false)
            setElapsed(Number(e.target.value))
          }}
        />
        <output>
          {mark(elapsed)} / {mark(length)}
        </output>
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {[1, 4, 10].map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </div>
      <Run
        events={data.events}
        links={data.links}
        actions={data.actions}
        receipt={data.receipt}
        start={start}
        end={start + length}
        at={start + elapsed}
      />
      <p className="cluster-source">
        Recorded {new Date(data.recordedAt).toLocaleString()} on{' '}
        {data.environment.platform ?? 'a local machine'}
        {commit && `, commit ${commit.slice(0, 7)}`}.{' '}
        {url?.startsWith('https://github.com/') && (
          <a href={url}>See the test run</a>
        )}
      </p>
    </>
  )
}

const presets = Object.entries(profiles) as [Profile, string][]
const sliders = [
  ['latencyMs', 'Delay, one way', 'ms', 1000, 10],
  ['jitterMs', 'Jitter', 'ms', 500, 10],
  ['lossPct', 'Loss', '%', 20, 0.5],
] as const

function Live() {
  const [run, setRun] = useState('')
  const [events, setEvents] = useState<StoredEvent[]>([])
  const [links, setLinks] = useState<LinkChange[]>([])
  const [actions, setActions] = useState<Recording['actions']>([])
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [connected, setConnected] = useState(false)
  const [problem, setProblem] = useState('')
  const [now, setNow] = useState(Date.now)
  const draft = useRef(0)
  const report: LinkReport | undefined = links[links.length - 1]

  useEffect(() => {
    const load = () =>
      fetch('/lab/history')
        .then((reply) => (reply.ok ? reply.json() : Promise.reject()))
        .then(setLinks, () => {})
    void load()
    void fetch('/v1/runs')
      .then((reply) => reply.json())
      .then((runs) => runs[0] && setRun((run) => run || runs[0].runId))
      .catch(() => setProblem('The cluster did not answer'))
    const poll = setInterval(load, 1000)
    const tick = setInterval(() => setNow(Date.now()), 500)
    return () => {
      clearInterval(poll)
      clearInterval(tick)
      clearTimeout(draft.current)
    }
  }, [])
  useEffect(() => {
    if (!run) return
    return followRun(
      run,
      (fresh, reset) =>
        setEvents((old) => (reset ? fresh : [...old, ...fresh])),
      setConnected,
    )
  }, [run])
  const verified = events.some(
    (event) => event.kind === 'verification.finished' && event.payload.ok,
  )
  useEffect(() => {
    if (!verified) return
    let current = true
    void fetch(`/v1/runs/${run}/receipt`)
      .then((reply) => (reply.ok ? reply.json() : null))
      .then((value) => current && setReceipt(value))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [verified, run])

  const act = (label: string, work: () => Promise<unknown>) => async () => {
    setProblem('')
    try {
      await work()
      if (label)
        setActions((all) => [...all, { at: new Date().toISOString(), label }])
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Request failed')
    }
  }
  const begin = act('', async () => {
    const id = await startRun()
    setEvents([])
    setActions([])
    setReceipt(null)
    setRun(id)
  })
  const first = events[0]
  const start = first ? Date.parse(first.receivedAt) : now
  const last = events[events.length - 1]
  const at = verified && last ? Date.parse(last.receivedAt) : now
  const active = !!run && !verified
  return (
    <>
      <div className="panel cluster-bar">
        <button className="primary" onClick={begin} disabled={active}>
          <Play size={16} /> {active ? 'Running' : 'Start a run'}
        </button>
        <Status tone={!run || connected ? 'mint' : 'amber'}>
          {!run || connected ? 'Connected to cluster' : 'Reconnecting'}
        </Status>
        {(['A', 'B'] as const).map((id) => (
          <button
            key={id}
            className="secondary"
            onClick={act(`ODC-${id} killed`, () => lab.crash(id))}
          >
            <Power size={15} /> Crash ODC-{id}
          </button>
        ))}
        {problem && (
          <span role="alert" className="amber">
            {problem}
          </span>
        )}
      </div>
      <section className="panel cluster-conditions">
        <h2>Link conditions</h2>
        <div role="group" aria-label="Condition presets">
          {presets.map(([id, name]) => (
            <button
              key={id}
              className="secondary"
              aria-pressed={report?.profile === id}
              onClick={act(`Conditions: ${name}`, () => lab.profile(id))}
            >
              {name}
            </button>
          ))}
        </div>
        {report && (
          <div className="cluster-sliders">
            {sliders.map(([key, name, unit, max, step]) => (
              <label key={key}>
                <span>
                  {name}
                  <b>
                    {report.conditions.a[key]} {unit}
                  </b>
                </span>
                <input
                  type="range"
                  min={0}
                  max={max}
                  step={step}
                  value={report.conditions.a[key]}
                  onChange={(e) => {
                    const change = { [key]: Number(e.target.value) }
                    const next = structuredClone(report)
                    for (const link of linkNames)
                      Object.assign(next.conditions[link], change)
                    next.profile = 'custom'
                    setLinks((all) => [
                      ...all,
                      { ...next, at: new Date().toISOString() },
                    ])
                    clearTimeout(draft.current)
                    draft.current = window.setTimeout(
                      act('', () =>
                        lab.custom(
                          Object.fromEntries(
                            linkNames.map((link) => [link, change]),
                          ),
                        ),
                      ),
                      150,
                    )
                  }}
                />
              </label>
            ))}
          </div>
        )}
      </section>
      <Run
        {...{ events, links, actions, receipt, start, at }}
        end={Math.max(start + 60_000, at)}
      />
    </>
  )
}

export default function Cluster() {
  const live = isLive()
  return (
    <main className="page cluster">
      <div className="page-heading">
        <div>
          <h1>{live ? 'Live cluster' : 'Recorded cluster test'}</h1>
          <p className="subtitle">
            {live
              ? 'Two Rust nodes and a ground gateway are running behind this page. Break a link or crash a node and watch the work survive.'
              : 'A real run of the real services, not the simulation. Two Rust nodes lose ground contact, hand the work over, survive a crash and deliver a verified result.'}
          </p>
        </div>
      </div>
      {live ? <Live /> : <Recorded />}
    </main>
  )
}
