import { memo } from 'react'
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import {
  scenarioNames,
  scenarios,
  stamp,
  type Scenario,
} from '../../../packages/contracts'
import { type Projection } from '../../../packages/domain/replay'
import { useClock } from './clock'
import { ButtonIcon } from './Controls'

type EventTone = 'danger' | 'warning' | 'ok'

function eventTone(e: Projection['events'][number]): EventTone | undefined {
  if (e.title === 'Ground contact lost' || e.title === 'Integrity check failed')
    return 'danger'
  if (
    e.title === 'Downlink paused' ||
    e.kind === 'migration.requested' ||
    e.kind === 'migration.deferred' ||
    e.title === 'Integrity unverified'
  )
    return 'warning'
  if (
    e.title === 'Ground contact restored' ||
    e.title === 'Downlink resumed' ||
    e.title === 'Fixture integrity verified'
  )
    return 'ok'
  return undefined
}

export const Playback = memo(function Playback({
  p,
  clock,
  next,
  scrub,
  seek,
  setScenario,
}: {
  p: Projection
  clock: ReturnType<typeof useClock>
  next?: number
  scrub: (t: number) => void
  seek: (t: number) => void
  setScenario: (s: Scenario) => void
}) {
  const received = [...new Set(p.events.map((e) => e.received))].sort(
    (a, b) => a - b,
  )
  const previous = received.filter((t) => t < p.t).at(-1)
  return (
    <section className="playback panel" aria-labelledby="timeline-title">
      <div className="section-head">
        <div>
          <Clock3 size={17} />
          <h2 id="timeline-title">Incident timeline</h2>
          <span className="micro duration">55 S REPLAY</span>
        </div>
        <label className="scenario">
          <SlidersHorizontal size={15} />
          <span>Scenario</span>
          <select
            aria-label="Scenario"
            value={p.scenario}
            onChange={(e) => setScenario(e.target.value as Scenario)}
          >
            {scenarios.map((s) => (
              <option key={s} value={s}>
                {scenarioNames[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="playback-body">
        <div className="transport">
          <button
            className="primary play"
            onClick={() => {
              if (p.t === 55) seek(0)
              clock.setPlaying(!clock.playing)
            }}
          >
            {clock.playing ? (
              <Pause size={16} />
            ) : p.t === 55 ? (
              <RotateCcw size={16} />
            ) : (
              <Play size={16} />
            )}{' '}
            {clock.playing ? 'Pause' : p.t === 55 ? 'Replay' : 'Play incident'}
          </button>
          <ButtonIcon label="Restart at zero" onClick={() => scrub(0)}>
            <RotateCcw size={17} />
          </ButtonIcon>
          <ButtonIcon
            label="Previous observed event"
            onClick={() => previous !== undefined && scrub(previous)}
            disabled={previous === undefined}
          >
            <ChevronLeft size={19} />
          </ButtonIcon>
          <ButtonIcon
            label="Skip to next ground report"
            onClick={() => next !== undefined && scrub(next)}
            disabled={next === undefined}
          >
            <ChevronRight size={19} />
          </ButtonIcon>
          <button
            className="icon-button speed"
            aria-label={`Playback speed ${clock.speed} times. Toggle speed`}
            onClick={() => clock.setSpeed((s) => (s === 1 ? 4 : 1))}
          >
            {clock.speed}×
          </button>
        </div>
        <div className="track">
          <div className="track-range">
            <div className="track-dots" aria-hidden="true">
              {received.map((t) => (
                <i
                  key={t}
                  style={{ left: `${(t / 55) * 100}%` }}
                  className={
                    p.events.some((e) => e.received === t && e.observed !== t)
                      ? 'late'
                      : ''
                  }
                />
              ))}
            </div>
            <input
              type="range"
              aria-label="Simulation time"
              aria-valuetext={`${p.t} seconds`}
              min="0"
              max="55"
              step="1"
              value={p.t}
              onChange={(e) => scrub(e.target.valueAsNumber)}
              style={
                { '--seek': `${(p.t / 55) * 100}%` } as React.CSSProperties
              }
            />
          </div>
          <div className="track-labels">
            <span>{stamp(0)}</span>
            <strong>{stamp(p.t)}</strong>
            <span>{stamp(55)}</span>
          </div>
        </div>
      </div>
    </section>
  )
})
export const History = memo(function History({
  p,
  truth,
  filter = '',
  setTruth,
}: {
  p: Projection
  truth: boolean
  filter?: string
  setTruth: (next: boolean) => void
}) {
  const query = filter.trim().toLowerCase()
  const filtered = !query
    ? p.events
    : p.events.filter((e) =>
        (e.title + ' ' + e.source + ' ' + e.detail + ' ' + e.id)
          .toLowerCase()
          .includes(query),
      )
  return (
    <section className="history panel">
      <div className="section-head">
        <div>
          <Activity size={17} />
          <h2>Events</h2>
          <span className="micro duration">{filtered.length} RECORDS</span>
        </div>
        {p.truth && (
          <button
            className="secondary"
            aria-expanded={truth}
            onClick={() => setTruth(!truth)}
          >
            <ShieldCheck size={16} /> Continuity evidence
          </button>
        )}
      </div>
      {p.truth && truth && (
        <div className="truth">
          <h3>Ground / Simulator truth</h3>
          <p>
            {p.truth.valid
              ? 'Continuity confirmed · 120 unique tiles, four per second, with one authorized owner per commit.'
              : 'Continuity unknown.'}
          </p>
          <p>Missing tile IDs: {p.truth.missing.join(', ') || 'None'}</p>
          <p>
            {p.scenario === 'peer-down'
              ? 'ODC-A · tiles 1–120 · epoch 1'
              : 'ODC-A · tiles 1–76 · epoch 1 → ODC-B · tiles 77–120 · epoch 2'}
          </p>
          <div className="truth-events">
            {p.truth.events.map((e) => (
              <p key={e.id}>
                <strong>{e.title}</strong> · Simulator {stamp(e.observed)} ·
                Ground {stamp(e.received)}
              </p>
            ))}
          </div>
        </div>
      )}
      <div className="event-list">
        {filtered.length === 0 && (
          <p className="empty-log">No matching events</p>
        )}
        {filtered
          .slice()
          .reverse()
          .map((e) => (
            <EventRow key={e.id} e={e} />
          ))}
      </div>
    </section>
  )
})

const EventRow = memo(function EventRow({
  e,
}: {
  e: Projection['events'][number]
}) {
  return (
    <details data-tone={eventTone(e)}>
      <summary>
        <span className="event-time">{stamp(e.received)}</span>
        <strong>{e.title}</strong>
        {e.observed !== e.received && (
          <span className="late-label">Late arrival</span>
        )}
        <ChevronDown size={16} />
      </summary>
      <div className="event-detail">
        <p>{e.detail}</p>
        <p>
          Source {e.source} · Observed {stamp(e.observed)} · Received{' '}
          {stamp(e.received)}
        </p>
        <code>{e.id}</code>
      </div>
    </details>
  )
})
