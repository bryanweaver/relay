import { Inspector } from './Compute'
import { Telemetry } from './Instruments'
import { ArrowRight, ArrowUp, X } from 'lucide-react'
import {
  network,
  replayNetwork,
  epoch,
  names,
  acquisition,
  motion,
} from '../../../packages/domain/network'
import { OrbitPreview } from './OrbitPreview'
import { EarthPreview, StartupEarth } from './EarthPreview'
import { solarPosition } from './solar'
import { useMemo, useCallback } from 'react'
import {
  Component,
  Suspense,
  useEffect,
  useState,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  Box,
  LocateFixed,
  Maximize,
  Minus,
  Plus,
  RadioTower,
  Satellite,
} from 'lucide-react'
import type { NodeId } from '../../../packages/contracts'
import {
  outputBytes,
  transfer,
  type Projection,
  type Transfer,
} from '../../../packages/domain/replay'
import { stamp } from '../../../packages/contracts'

export type CameraAction = {
  kind: 'reset' | 'back' | 'fit' | 'focus' | 'in' | 'out'
  nonce: number
}
export type SceneProps = {
  net: ReturnType<typeof network>
  down: number[]
  flow: Transfer | null
  /** Node ids the transfer visits, in order. Empty without a transfer. */
  flowPath: number[]
  /** Milliseconds per replay tick while playing, otherwise null. */
  pace: number | null
  /** Relays to name on the globe. */
  hops: number[]
  tracker: RefObject<HTMLOListElement | null>
  sun: [number, number, number]
  selected: NodeId
  /** Spacecraft the camera flies to: an ODC or a relay. */
  target: number
  ground: boolean
  disconnected: [boolean, boolean]
  peer: boolean | null
  action: CameraAction
  failed: () => void
  ready: () => void
}
const nodeName = (i: number) =>
  i === 0
    ? 'ODC-A'
    : i === 1
      ? 'ODC-B'
      : (names[i]?.replace('AETHER-', 'R') ?? 'Ground')
const letter = (i: number): NodeId => (i ? 'B' : 'A')
const stars = Array.from({ length: 95 }, (_, i) => ({
  x: (i * 113.71) % 800,
  y: (i * 87.29) % 420,
  r: i % 9 === 0 ? 1.1 : 0.5,
  opacity: 0.14 + (i % 6) * 0.067,
}))
const starfield = (
  <svg
    className="starfield"
    viewBox="0 0 800 420"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    {stars.map(({ opacity, ...star }, i) => (
      <circle key={i} cx={star.x} cy={star.y} r={star.r} opacity={opacity} />
    ))}
  </svg>
)
class SceneBoundary extends Component<
  { children: ReactNode; failed: () => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.failed()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
function Diagram({
  sun,
  selected,
  target,
  inspect,
  ground,
  disconnected,
  peer,
  net,
  down,
}: SceneProps & { inspect: (craft: number) => void }) {
  const order = [0, 3, 6, 8, 1, 9, 4, 7, 5, 2]
  const coords = names.map((_, i) => {
    const angle = Math.PI * (1.15 + order.indexOf(i) / 5)
    return [400 + 300 * Math.cos(angle), 200 + 127 * Math.sin(angle)]
  })
  coords.push([400, 196])
  const poly = (path: number[]) =>
    path.map((i) => coords[i].join(',')).join(' ')

  return (
    <div className="diagram">
      <EarthPreview sun={sun} />
      <svg
        viewBox="0 0 800 400"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Illustrative orbit. Ground ${ground ? 'connected' : 'offline'}. Peer link ${peer === null ? 'unknown' : peer ? 'available' : 'unavailable'}.`}
      >
        <ellipse
          cx="400"
          cy="200"
          rx="300"
          ry="127"
          className="orbit-outline"
        />
        {peer !== false && (
          <polyline
            points={poly(net.peer)}
            className={peer ? 'peer-path' : 'unknown-path'}
          />
        )}
        {ground && <polyline points={poly(down)} className="ground-path" />}
        {names.map((name, i) => (
          <circle
            key={name}
            cx={coords[i][0]}
            cy={coords[i][1]}
            r={i < 2 ? 9 : 6}
            className={
              (i === target ? 'active-marker' : 'idle-marker') +
              (i < 2 && disconnected[i] ? ' offline' : '')
            }
          >
            <title>{name}</title>
          </circle>
        ))}
        <circle
          cx="400"
          cy="196"
          r="7"
          className={'gateway-marker' + (ground ? '' : ' offline')}
        />
      </svg>
      <button
        className="diagram-node node-a"
        aria-pressed={selected === 'A'}
        data-disconnected={disconnected[0] || undefined}
        onClick={() => inspect(0)}
      >
        <Satellite size={15} /> ODC-A
      </button>
      <button
        className="diagram-node node-b"
        aria-pressed={selected === 'B'}
        data-disconnected={disconnected[1] || undefined}
        onClick={() => inspect(1)}
      >
        <Satellite size={15} /> ODC-B
      </button>
      {names.map(
        (name, i) =>
          i > 1 && (
            <button
              key={name}
              className="craft-hit"
              data-name={nodeName(i)}
              aria-label={'Inspect relay ' + nodeName(i)}
              style={{
                left: coords[i][0] / 8 + '%',
                top: coords[i][1] / 4 + '%',
                translate: '-50% -50%',
              }}
              onClick={() => inspect(i)}
            />
          ),
      )}
      <span
        className="diagram-node gateway"
        data-online={ground}
        title="Simulated gateway near Johnson Space Center, Houston, Texas"
      >
        <RadioTower size={15} /> Ground
      </span>
    </div>
  )
}
export function Topology({
  p,
  selected,
  select,
  focus,
  setFocus,
  action,
  setAction,
  pace,
}: {
  pace: number | null
  p: Projection
  selected: NodeId
  select: (id: NodeId) => void
  /** Spacecraft with an open card, or null. */
  focus: number | null
  setFocus: (craft: number | null) => void
  action: CameraAction
  setAction: (kind: CameraAction['kind']) => void
}) {
  const [details, setDetails] = useState(false)
  const [closing, setClosing] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const target = focus ?? (selected === 'A' ? 0 : 1)
  const relay = focus !== null && focus > 1
  const inspect = (craft: number) => {
    if (craft < 2) select(letter(craft))
    setFocus(craft)
    setAction('focus')
  }
  useEffect(() => {
    if (details) {
      setClosing(false)
      drawer.current?.showModal()
    }
  }, [details])
  const sample = p.nodes.find((n) => n.node === selected)!
  const labels = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = stage.current
    const onLoss = (event: Event) => {
      event.preventDefault()
      setMode('diagram')
    }
    element?.addEventListener('webglcontextlost', onLoss, true)
    return () => element?.removeEventListener('webglcontextlost', onLoss, true)
  }, [])
  const [mode, setMode] = useState<'3d' | 'diagram'>(() =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    !window.WebGL2RenderingContext
      ? 'diagram'
      : '3d',
  )
  const [painted, setPainted] = useState(false)
  // Mounted by hand instead of through lazy(): React holds a Suspense reveal
  // for up to 300 ms, which was the longest single wait in globe startup.
  const [Globe, setGlobe] = useState<typeof import('./Globe').default | null>(
    null,
  )
  useEffect(() => {
    if (mode !== '3d') return
    let active = true
    // Let the browser paint Earth and the dashboard first.
    const frame = requestAnimationFrame(() =>
      setTimeout(() => {
        import('./Globe').then(
          (module) => active && setGlobe(() => module.default),
          () => active && setMode('diagram'),
        )
      }),
    )
    return () => {
      active = false
      cancelAnimationFrame(frame)
    }
  }, [mode])
  const ready = useCallback(() => setPainted(true), [])
  const failed = useCallback(() => setMode('diagram'), [])
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) setNow(Date.now())
    }
    const timer = setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const [live, setLive] = useState(false)
  const archived = Math.abs(now - epoch) > 7 * 86400000
  const current = live && !archived
  const time = Math.floor(now / 1000) * 1000
  const net = useMemo(
    () => (current ? network(time) : replayNetwork(p.t)),
    [current, time, p.t],
  )
  const peer = current ? net.peer.length > 0 : p.peer
  const down = current
    ? net.down[Number(selected === 'B')].length
      ? net.down[Number(selected === 'B')]
      : net.down[Number(selected !== 'B')]
    : net.down[Number(p.lastOwner === 'B')]
  const connected = current
    ? net.contacts.length > 0
    : p.ground && down.length > 0
  const offlineA = current
    ? (net.contacts.length > 0 && net.down[0].length === 0) ||
      (net.edges[0].length === 0 && !net.contacts.includes(0))
    : p.ground &&
      (net.down[0].length === 0 || (p.peer === false && p.owner === 'B'))
  const offlineB = current
    ? (net.contacts.length > 0 && net.down[1].length === 0) ||
      (net.edges[1].length === 0 && !net.contacts.includes(1))
    : p.ground &&
      (net.down[1].length === 0 || (p.peer === false && p.owner === 'A'))
  const disconnected = useMemo<[boolean, boolean]>(
    () => [offlineA, offlineB],
    [offlineA, offlineB],
  )
  const search =
    current && !net.contacts.length ? Math.floor(time / 60000) * 60000 : null
  const next = useMemo(
    () => (search === null ? null : acquisition(search)),
    [search],
  )
  const wait = next ? Math.ceil((next - time) / 1000) : 0
  const routeText = net.peer.map((i) => names[i]).join(' → ')
  const travel = useMemo(
    () => (focus === null ? null : motion(focus, net.time)),
    [focus, net.time],
  )
  const dismiss = () => {
    setFocus(null)
    setAction('back')
  }
  const minute = Math.floor(now / 60000)
  const solar = useMemo(() => solarPosition(minute * 60000), [minute])
  // Transfers belong to the recorded pass, not to the current geometry.
  const flow = useMemo(() => (current ? null : transfer(p)), [current, p])
  const flowPath = useMemo(
    () =>
      !flow
        ? []
        : flow.kind === 'downlink'
          ? [...net.down[flow.from === 'A' ? 0 : 1]].reverse()
          : net.peer,
    [flow, net],
  )
  const hops = useMemo(
    () =>
      [
        ...new Set([
          ...(flow ? flowPath : net.peer),
          ...(relay ? [focus] : []),
        ]),
      ].filter((i) => i > 1 && i < names.length),
    [flow, flowPath, net, relay, focus],
  )
  // Only what ground reports support. A relay sends no telemetry of its own.
  const carrying = (craft: number) => {
    if (current) return 'Not tracked live'
    if (!p.ground) return 'Unknown'
    if (flow && flowPath.includes(craft))
      return flow.kind === 'downlink' ? 'Downlink' : 'Checkpoint'
    return net.peer.includes(craft) || down.includes(craft)
      ? 'On route, idle'
      : 'Idle'
  }
  // An ODC lists its route to the other ODC, a relay everything in its sight.
  const neighbors =
    focus === null
      ? []
      : relay
        ? net.edges[focus]
        : !net.peer.length
          ? [1 - focus]
          : focus === 0
            ? net.peer.slice(1)
            : net.peer.slice(0, -1).reverse()
  const tracker = useRef<HTMLOListElement>(null)
  const megabytes = p.bytes / 1e6 + ' / ' + outputBytes / 1e6 + ' MB'
  const flowText = flow
    ? flow.kind === 'downlink'
      ? 'Downlink · ' + megabytes
      : 'Checkpoint to ODC-B · occurred ' + stamp(flow.observed)
    : !current && !p.ground && p.bytes > 0
      ? 'Downlink paused · ' + megabytes
      : ''
  const outageText =
    !current && !p.ground && !flowText
      ? 'Ground contact lost · Holding ' +
        stamp(p.last) +
        ' report (' +
        p.age +
        ' s stale)'
      : ''
  const props = {
    net,
    down,
    flow,
    flowPath,
    pace,
    hops,
    tracker,
    sun: solar.vector,
    selected,
    target,
    ground: connected,
    disconnected,
    peer,
    action,
    failed,
    ready,
  }
  return (
    <section
      className="scene panel"
      data-sky={mode === '3d' && painted ? '3d' : 'flat'}
      data-ground={connected ? 'online' : 'offline'}
      aria-labelledby="scene-title"
    >
      <div className="section-head scene-head">
        <div>
          <Box size={16} />
          <h2 id="scene-title">Orbital topology</h2>
        </div>
        {current && (
          <time
            className="solar-time"
            dateTime={new Date(net.time).toISOString()}
          >
            {new Date(net.time).toISOString().slice(11, 19)} UTC
          </time>
        )}
        {archived ? (
          <span
            className="micro orbit-scale"
            title="Altitude is drawn at four times its true height. Sunlight follows the current time."
          >
            4× alt
          </span>
        ) : (
          <button
            className="micro orbit-mode"
            aria-label="Use current orbital geometry"
            aria-pressed={current}
            onClick={() => setLive(!current)}
            title="Toggle between the recorded Houston pass and current line-of-sight estimates. The incident always uses the recorded pass. Altitude is drawn at four times its true height. Sunlight follows the current time."
          >
            {current ? 'Now' : 'Replay'} · 4× alt
          </button>
        )}
      </div>
      {starfield}
      <aside className="orbit-details">
        <strong>
          {current ? 'Current geometry' : 'Recorded pass'} ·{' '}
          {new Date(net.time).toISOString().slice(11, 19)} UTC
        </strong>
        <span>ODC-A → ODC-B · geometric route</span>
        <b>{routeText || 'No available path'}</b>
        <span>Above Houston’s 10° mask</span>
        <b>{net.contacts.map((i) => names[i]).join(', ') || 'None'}</b>
        <span>10 spacecraft · altitude shown at 4×</span>
      </aside>
      <div
        ref={stage}
        className="scene-stage"
        data-phase={
          mode === 'diagram' ? 'diagram' : painted ? 'ready' : 'loading'
        }
      >
        {mode === '3d' && (
          <div className="globe-label" ref={labels}>
            {(['A', 'B'] as const).map((id, i) => (
              <button
                key={id}
                className="diagram-node satellite-label"
                title={'Inspect ODC-' + id}
                aria-label={'ODC-' + id}
                aria-pressed={props.selected === id}
                data-disconnected={disconnected[i] || undefined}
                onClick={() => inspect(i)}
              >
                <Satellite size={15} /> ODC-{id}
              </button>
            ))}
            <span
              className="diagram-node gateway"
              data-online={connected}
              title="Simulated gateway near Johnson Space Center, Houston, Texas"
            >
              <RadioTower size={15} /> Ground
            </span>
            {names.map((name, i) => (
              <button
                key={name}
                className={i < 2 ? 'orbit-hit' : 'craft-hit'}
                tabIndex={i < 2 ? -1 : undefined}
                data-name={nodeName(i)}
                aria-label={'Inspect ' + (i < 2 ? '' : 'relay ') + nodeName(i)}
                onClick={() => inspect(i)}
              />
            ))}
            {hops.map((i) => (
              <span key={i} className="hop-label" aria-hidden="true">
                {nodeName(i)}
              </span>
            ))}
          </div>
        )}
        {mode === '3d' && !painted && (
          <>
            <StartupEarth />
            <OrbitPreview
              net={net}
              labels={labels}
              peer={peer}
              connected={connected}
              disconnected={disconnected}
              down={down}
            />
          </>
        )}
        {mode === '3d' ? (
          <SceneBoundary failed={props.failed}>
            <Suspense fallback={null}>
              <div className="webgl-layer">
                {Globe && <Globe {...props} labels={labels} />}
              </div>
            </Suspense>
          </SceneBoundary>
        ) : (
          <Diagram {...props} inspect={inspect} />
        )}
      </div>
      {focus !== null && (
        <aside
          className="node-peek"
          aria-label="Selected node"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || details) return
            event.stopPropagation()
            dismiss()
          }}
        >
          <div>
            <strong>{nodeName(focus)}</strong>
            {relay ? (
              current &&
              net.edges[focus].length === 0 &&
              !net.contacts.includes(focus) ? (
                <span className="danger">Offline</span>
              ) : (
                <span>Relay · {names[focus]}</span>
              )
            ) : disconnected[focus] ? (
              <span className="danger">Offline</span>
            ) : (
              <span className={p.age ? 'amber' : 'mint'}>
                {p.age
                  ? 'Last known · ' + p.age + 's ago'
                  : p.owner === selected
                    ? 'Owner'
                    : 'Standby'}
              </span>
            )}
            <button aria-label="Dismiss node summary" onClick={dismiss}>
              <X size={14} />
            </button>
          </div>
          {relay ? (
            <div>
              <span>
                Data <b>{carrying(focus)}</b>
              </span>
              <span>
                Ground{' '}
                <b>
                  {net.contacts.includes(focus) ? 'In view' : 'Not in view'}
                </b>
              </span>
            </div>
          ) : (
            <div>
              <span>
                Power{' '}
                <b className={sample.power < 20 ? 'amber' : ''}>
                  {sample.power}%
                </b>
              </span>
              <span>
                Free <b>{sample.freeMB / 1000} GB</b>
              </span>
              <button
                className="node-more"
                aria-haspopup="dialog"
                onClick={() => setDetails(true)}
              >
                Details <ArrowRight size={13} />
              </button>
            </div>
          )}
          {travel && (
            <div className="node-motion">
              <span title="Ground-track heading and orbital speed from SGP4">
                <ArrowUp
                  size={13}
                  style={{ rotate: travel.heading + 'deg' }}
                  aria-hidden="true"
                />
                <b>{travel.compass}</b> {travel.speed.toFixed(2)} km/s ·{' '}
                {Math.round(travel.altitude)} km
              </span>
            </div>
          )}
          <div className="node-links">
            <span>{relay ? 'Sees' : 'Route'}</span>
            {neighbors.map((i) => (
              <button
                key={i}
                title={'Ride the orbit to ' + nodeName(i)}
                onClick={() => inspect(i)}
              >
                {nodeName(i)}
              </button>
            ))}
          </div>
        </aside>
      )}
      <dialog
        className="node-drawer"
        ref={drawer}
        aria-label={'ODC-' + selected + ' details'}
        onClose={() => {
          setDetails(false)
          setClosing(true)
          const el = drawer.current
          if (el)
            void Promise.allSettled(
              el.getAnimations().map((a) => a.finished),
            ).then(() => setClosing(false))
        }}
        onClick={(e) => {
          if (
            e.target === e.currentTarget &&
            e.clientX < e.currentTarget.getBoundingClientRect().left
          )
            drawer.current?.close()
        }}
      >
        <header>
          <strong>ODC-{selected} · Telemetry</strong>
          <button
            aria-label="Close node details"
            onClick={() => drawer.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        {(details || closing) && (
          <div className="drawer-content">
            <Inspector
              p={p}
              node={selected}
              focus={() => {
                drawer.current?.close()
                setAction('focus')
              }}
            />
            <Telemetry p={p} node={selected} />
          </div>
        )}
      </dialog>
      {flowText && (
        <div className="scene-flow" data-kind={flow?.kind ?? 'paused'}>
          {flowText}
          {flowPath.length > 1 && (
            <ol
              ref={tracker}
              className="flow-route"
              data-static={mode === 'diagram' || undefined}
              aria-label="Route taken by this transfer"
            >
              {flowPath.map((i) => (
                <li key={i}>{nodeName(i)}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {outageText && (
        <div className="scene-outage" role="status">
          {outageText}
        </div>
      )}
      <div
        className="scene-legend"
        title={
          routeText +
          ' · 8 simulated relay nodes · 10° ground mask · altitude exaggerated 4×'
        }
      >
        {mode === 'diagram' ? (
          <span>2D topology</span>
        ) : (
          <span title="The bright end of each tail leads. It points where the spacecraft is going.">
            <i className="legend-travel" />
            Travel
          </span>
        )}
        <span>
          <i className="legend-peer" />
          {!net.peer.length || peer === false
            ? 'No route'
            : net.peer.length === 2
              ? 'Direct'
              : net.peer.length - 1 + ' hops'}
          {peer === null ? ' possible' : ''}
        </span>
        <span data-offline={!connected || undefined}>
          <i className="legend-ground" />
          {connected
            ? current
              ? 'In view'
              : 'Ground link'
            : wait > 0
              ? 'Contact ~' + Math.floor(wait / 60) + 'm ' + (wait % 60) + 's'
              : current
                ? 'No path'
                : 'Offline'}
        </span>
      </div>
      {mode === '3d' && (
        <div
          className="scene-tools"
          role="group"
          aria-label="Globe camera"
          inert={!painted}
        >
          <button
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => setAction('in')}
          >
            <Plus size={16} />
          </button>
          <button
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => setAction('out')}
          >
            <Minus size={16} />
          </button>
          <button
            aria-label="Reset view"
            title="Reset view"
            onClick={() => {
              setFocus(null)
              setAction('reset')
            }}
          >
            <LocateFixed size={17} />
          </button>
          <button
            aria-label="Fit pair"
            title="Fit pair"
            onClick={() => setAction('fit')}
          >
            <Maximize size={16} />
          </button>
        </div>
      )}
    </section>
  )
}
