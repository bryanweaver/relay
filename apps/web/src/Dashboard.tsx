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
import { Sparkline } from './Compute'
import { RelayPath, LinkDetails, Telemetry } from './Instruments'

const panels = [
  'Compute',
  'Orbital network',
  'Connectivity',
  'Workload',
  'Events',
]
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
  startPanel,
  inspector,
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
  /** Panel to open first, or -1 for the overview. */
  startPanel: number
  inspector: (openGlobe: () => void) => ReactNode
  history: (filter: string) => ReactNode
  playback: ReactNode
  workload: ReactNode
  share: () => void
  shareState: string
  playing: boolean
  toggle: () => void
}) {
  const [full, setFull] = useState(() =>
    startPanel < 0
      ? panels.indexOf(location.hash.slice(1).replaceAll('%20', ' '))
      : startPanel,
  )
  const [started, setStarted] = useState(startPanel)
  if (started !== startPanel) {
    setStarted(startPanel)
    setFull(startPanel)
  }
  const [show, setShow] = useState(false)
  const [flip, setFlip] = useState(
    () => localStorage.getItem('relay-layout') === 'flip',
  )
  const [error, setError] = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const [filter, setFilter] = useState('')
  const net = replayNetwork(p.t)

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
      if (/^[1-5]$/.test(e.key)) {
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
            : 'Reports restored · ODC-B took over at ' + stamp(20)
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
      data-ground={p.ground ? 'online' : 'offline'}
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
          <span className={p.age ? 'age-stale' : undefined}>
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
              {p.nodes.map((n) => {
                const disconnected =
                  p.ground &&
                  p.peer === false &&
                  p.owner !== null &&
                  n.node !== p.owner
                return (
                  <button
                    key={n.node}
                    aria-pressed={node === n.node}
                    data-disconnected={disconnected || undefined}
                    onClick={() => select(n.node)}
                  >
                    <div>
                      <strong>
                        <i
                          className="node-lamp"
                          data-mode={
                            disconnected
                              ? 'offline'
                              : p.age
                                ? 'stale'
                                : n.node === p.owner
                                  ? 'active'
                                  : 'standby'
                          }
                        />
                        ODC-{n.node}
                      </strong>
                      <small>
                        {disconnected
                          ? 'Offline'
                          : n.node === p.lastOwner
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
                    <Sparkline p={p} node={n.node} compact />
                  </button>
                )
              })}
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
                  <span className={!p.ground ? 'danger' : undefined}>
                    Ground
                  </span>{' '}
                  <b className={p.ground ? 'mint' : 'danger'}>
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
              <Layers3 size={16} />
              Workload <small>RUN {p.id}</small>
            </h2>
            {full === 3 ? (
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
          4,
          <>
            {full === 4 && (
              <input
                className="search-events"
                type="search"
                placeholder="Filter received events"
                aria-label="Filter received events"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            <div className="log-shell">{history(full === 4 ? filter : '')}</div>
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
