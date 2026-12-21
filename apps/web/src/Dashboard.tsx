import { Attention } from './Attention'
import {
  useLayoutEffect,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import {
  SlidersHorizontal,
  Maximize2,
  Minimize2,
  Radio,
  Zap,
  Layers3,
  Satellite,
  MonitorPlay,
  Expand,
  Columns2,
  ExternalLink,
  Link2,
  Pause,
  Play,
} from 'lucide-react'
import { replayNetwork } from '../../../packages/domain/network'
import { stamp, type NodeId } from '../../../packages/contracts'
import type { Projection } from '../../../packages/domain/replay'
import './dashboard.css'
import { PowerDial, RelayPath, LinkDetails, Telemetry } from './Instruments'

const panels = [
  'Compute',
  'Orbital network',
  'Connectivity',
  'Power',
  'Workload',
  'Events',
]
function Time() {
  const [now, set] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => set(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <time>{now.toISOString().slice(11, 19)} UTC</time>
}
function Meter({
  label,
  value,
  text,
  low = false,
}: {
  label: string
  value: number
  text: string
  low?: boolean
}) {
  return (
    <div className={'gauge' + (low ? ' low' : '')}>
      <div>
        <span>{label}</span>
        <b>{text}</b>
      </div>
      <div className="bar">
        <i style={{ width: value + '%' }} />
      </div>
    </div>
  )
}
export function Dashboard({
  p,
  node,
  select,
  globe,
  initialCompute,
  inspector,
  chart,
  history,
  playback,
  workload,
  share,
  shareState,
  playing,
  toggle,
}: {
  p: Projection
  node: NodeId
  select: (id: NodeId) => void
  globe: ReactNode
  initialCompute: boolean
  inspector: (openGlobe: () => void) => ReactNode
  chart: ReactNode
  history: (filter: string) => ReactNode
  playback: ReactNode
  workload: ReactNode
  share: () => void
  shareState: string
  playing: boolean
  toggle: () => void
}) {
  const [full, setFull] = useState(() =>
    initialCompute
      ? 0
      : panels.indexOf(location.hash.slice(1).replaceAll('%20', ' ')),
  )
  const [show, setShow] = useState(false)
  const [flip, setFlip] = useState(
    () => localStorage.getItem('relay-layout') === 'flip',
  )
  const [error, setError] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const [filter, setFilter] = useState('')
  const net = replayNetwork(p.t)

  const sample = p.nodes.find((n) => n.node === node)!
  const status =
    p.verification === 'failed'
      ? 'Integrity failure'
      : !p.ground
        ? 'Contact lost'
        : p.receipt
          ? 'Delivery verified'
          : p.verification === 'unverified'
            ? 'Unverified'
            : 'Connected'
  const orbitPanel = useRef<HTMLElement>(null)
  const previousBounds = useRef<DOMRect | null>(null)
  const pendingFocus = useRef<number | null>(null)
  useLayoutEffect(() => {
    const panel = orbitPanel.current
    const from = previousBounds.current
    previousBounds.current = null
    if (
      panel &&
      from &&
      from.width &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const to = panel.getBoundingClientRect()
      if (to.width && to.height) {
        const dx = from.left + from.width / 2 - to.left - to.width / 2
        const dy = from.top + from.height / 2 - to.top - to.height / 2
        const scale = Math.min(from.width / to.width, from.height / to.height)
        panel.animate(
          [
            { transform: `translate(${dx}px,${dy}px) scale(${scale})` },
            { transform: 'none' },
          ],
          { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' },
        )
      }
    }
    const index = pendingFocus.current
    pendingFocus.current = null
    if (index !== null) refs.current[index]?.focus({ preventScroll: true })
  }, [full])
  function expand(i: number) {
    const next = full === i ? -1 : i
    if ((full === -1 && next === 1) || (full === 1 && next === -1)) {
      const panel = orbitPanel.current
      previousBounds.current = panel?.getBoundingClientRect() ?? null
      panel?.getAnimations().forEach((animation) => animation.cancel())
    }
    pendingFocus.current = next < 0 ? full : next
    setFull(next)
    if (next < 0) setShow(false)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open], :popover-open')) return
      if (e.key === 'Escape' && full >= 0) {
        expand(full)
        return
      }
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.repeat ||
        (e.target as HTMLElement)?.closest('input,select,textarea')
      )
        return
      if (/^[1-6]$/.test(e.key)) {
        setShow(false)
        expand(Number(e.key) - 1)
      }
    }
    const change = () => setFullscreen(Boolean(document.fullscreenElement))
    window.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', change)
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', change)
    }
  }, [full])
  function panel(i: number, content: ReactNode) {
    const active = full === i
    return (
      <section
        ref={i === 1 ? orbitPanel : undefined}
        className={'module slot' + i + (active ? ' maximized' : '')}
        aria-label={panels[i]}
        hidden={full !== -1 && !active}
        onDoubleClick={(e) => {
          if (
            !(e.target as HTMLElement).closest(
              'button,a,input,select,summary,canvas',
            )
          )
            expand(i)
        }}
      >
        <div className="module-buttons">
          {active && (
            <button
              title="Open independent replay in another window"
              aria-label="Open panel in new window"
              onClick={() => {
                const url = new URL(location.href)
                url.hash = panels[i]
                window.open(
                  url,
                  '_blank',
                  'noopener,popup,width=1200,height=800',
                )
              }}
            >
              <ExternalLink size={15} />
            </button>
          )}
          <button
            ref={(el) => {
              refs.current[i] = el
            }}
            title={active ? 'Restore (Esc)' : panels[i] + ' · ' + (i + 1)}
            aria-label={(active ? 'Restore ' : 'Expand ') + panels[i]}
            onClick={() => expand(i)}
          >
            {active ? <Minimize2 size={16} /> : <Maximize2 size={15} />}
          </button>
        </div>
        {content}
      </section>
    )
  }
  const annotation =
    p.t === 55
      ? 'Replay complete'
      : p.age
        ? 'Contact lost · holding the last confirmed report'
        : p.t >= 40 && p.t < 43
          ? p.scenario === 'peer-down'
            ? 'Handoff deferred · ODC-A retained ownership'
            : 'Reports restored · ODC-B took over at T+20'
          : p.events.at(-1)?.title

  const reduced = p.completed === 120
  return (
    <main
      className={
        'console' +
        (flip ? ' flipped' : '') +
        (show ? ' presenting' : '') +
        (full >= 0 ? ' zoomed' : '')
      }
    >
      <h1 className="sr-only">Orbital operations</h1>
      <div className="strip">
        <div className="signal">
          <span
            className={
              p.verification === 'failed'
                ? 'danger'
                : p.age || p.verification === 'unverified'
                  ? 'amber'
                  : 'mint'
            }
          >
            <span role="status">● {status}</span>
          </span>
          <b>{p.owner ? 'Owner · ODC-' + p.owner : 'Current owner unknown'}</b>
          <span>
            Age <b>{p.age} s</b>
          </span>
          <Attention
            p={p}
            panels={panels}
            open={(item) => {
              if (item.node) select(item.node)
              if (full !== item.panel) expand(item.panel)
            }}
          />
          <Time />
        </div>
        <div className="options">
          {shareState && <output>{shareState}</output>}
          <button
            aria-label="Share replay"
            title="Share replay"
            onClick={share}
          >
            <Link2 size={16} />
          </button>
          <button
            popoverTarget="display-options"
            aria-label="Display settings"
            title="Display settings"
          >
            <SlidersHorizontal size={16} />
          </button>
          <div
            id="display-options"
            popover="auto"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button'))
                e.currentTarget.hidePopover()
            }}
          >
            <button
              aria-label="Swap side panels"
              title="Swap side panels"
              aria-pressed={flip}
              onClick={() => {
                localStorage.setItem('relay-layout', flip ? 'normal' : 'flip')
                setFlip(!flip)
              }}
            >
              <Columns2 size={16} /> Swap side panels
            </button>
            <button
              aria-label="Presentation mode"
              title="Presentation mode"
              onClick={() => {
                setFull(1)
                setShow(true)
                if (!playing) toggle()
              }}
            >
              <MonitorPlay size={17} /> Presentation mode
            </button>
            <button
              aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
              title="Full screen"
              onClick={async () => {
                try {
                  if (document.fullscreenElement)
                    await document.exitFullscreen()
                  else await document.documentElement.requestFullscreen()
                } catch {
                  setError('Full screen unavailable')
                }
              }}
            >
              <Expand size={16} />{' '}
              {fullscreen ? 'Exit full screen' : 'Full screen'}
            </button>
          </div>
          {error && <small>{error}</small>}
        </div>
      </div>
      <div className="modules">
        {panel(
          0,
          <>
            <h2>
              <Satellite size={16} />
              Compute <small>{p.age ? 'Last known' : '2 nodes'}</small>
            </h2>
            <div className="node-stack">
              {p.nodes.map((n) => (
                <button
                  key={n.node}
                  aria-pressed={node === n.node}
                  onClick={() => select(n.node)}
                >
                  <div>
                    <strong>
                      <i
                        className="node-lamp"
                        data-mode={
                          p.age
                            ? 'stale'
                            : n.node === p.owner
                              ? 'active'
                              : 'standby'
                        }
                      />
                      ODC-{n.node}
                    </strong>
                    <small>
                      {n.node === p.lastOwner
                        ? p.age
                          ? 'Last owner'
                          : 'Owner'
                        : p.age
                          ? 'Unknown'
                          : 'Standby'}
                    </small>
                  </div>
                  <Meter
                    label="Scratch free"
                    value={n.freeMB / 40}
                    text={n.freeMB / 1000 + ' / 4 GB'}
                  />
                  <Meter
                    label="Power headroom"
                    value={n.power}
                    text={n.power + '%'}
                    low={n.power < 20}
                  />
                </button>
              ))}
            </div>
            {full === 0 && (
              <div className="compute-detail">
                <Telemetry p={p} node={node} />
                {inspector(() => expand(1))}
              </div>
            )}
          </>,
        )}
        {panel(1, globe)}
        {panel(
          2,
          <>
            <h2>
              <Radio size={16} />
              Connectivity
            </h2>
            {full === 2 ? (
              <LinkDetails p={p} route={net.peer} />
            ) : (
              <div className="readouts">
                <div>
                  Ground{' '}
                  <b className={p.ground ? 'mint' : 'amber'}>
                    {p.ground ? 'Connected' : 'Offline'}
                  </b>
                </div>
                <RelayPath p={p} route={net.peer} />
                <div>
                  Link capacity <b>{p.ground ? '8 MB/s' : 'Paused'}</b>
                </div>
              </div>
            )}
          </>,
        )}
        {panel(
          3,
          <>
            <h2>
              <Zap size={16} />
              Power
            </h2>
            <div className="power-body">
              <div className="dial-row">
                <PowerDial power={sample.power} age={p.age} />
                <div className="dial-caption">
                  <h3>ODC-{node}</h3>
                  <span>Headroom</span>
                  <small
                    className={p.age || sample.power < 20 ? 'amber' : 'muted'}
                  >
                    {p.age
                      ? 'Held · ' + p.age + 's'
                      : sample.power < 20
                        ? 'Below 20%'
                        : 'Limit 20%'}
                  </small>
                </div>
              </div>
              {full === 3 ? <Telemetry p={p} node={node} powerOnly /> : chart}
              {full === 3 && (
                <p>
                  Headroom below 20% triggers a migration request. Blank
                  intervals indicate missing reports. Last observed at{' '}
                  {stamp(p.last)}.
                </p>
              )}
            </div>
          </>,
        )}
        {panel(
          4,
          <>
            <h2>
              <Layers3 size={16} />
              Workload <small>RUN {p.id}</small>
            </h2>
            {full === 4 ? (
              workload
            ) : (
              <div className="job">
                <div>
                  <strong>Screening v1</strong>
                  <span>
                    {p.age
                      ? 'Last reported'
                      : reduced
                        ? 'Processed'
                        : 'Running'}
                  </span>
                </div>
                <Meter
                  label="Confirmed tiles"
                  value={p.completed / 1.2}
                  text={p.completed + ' / 120'}
                />
                <div>
                  Delivery{' '}
                  <b>
                    {p.bytes / 1e6} MB {reduced ? ' / 48 MB' : ''} ·{' '}
                    {p.verification}
                  </b>
                </div>
              </div>
            )}
          </>,
        )}
        {panel(
          5,
          <>
            {full === 5 && (
              <input
                className="search-events"
                type="search"
                placeholder="Filter received events"
                aria-label="Filter received events"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            <div className="log-shell">{history(full === 5 ? filter : '')}</div>
          </>,
        )}
      </div>
      {show ? (
        <div className="narration">
          <button onClick={toggle}>
            {playing ? <Pause size={16} /> : <Play size={16} />}{' '}
            {playing ? 'Pause' : 'Play'}
          </button>
          <span>
            {stamp(p.t)} · {annotation}
          </span>
          <button onClick={() => expand(1)}>Exit presentation</button>
        </div>
      ) : (
        playback
      )}
    </main>
  )
}
