import { Dashboard } from './Dashboard'
import { lazy, Suspense, useRef, useState } from 'react'
import { useReplay } from './useReplay'
import {
  ArrowRight,
  ArrowUpRight,
  CircleHelp,
  Clock3,
  Layers3,
  Link2,
  Orbit,
  Radio,
  Satellite,
  X,
} from 'lucide-react'
import { stamp } from '../../../packages/contracts'
import { integrity } from '../../../packages/domain/replay'
import { Topology, type CameraAction } from './Topology'
import { ButtonIcon, Status } from './Controls'
import { Sparkline, Inspector } from './Compute'
import { Playback, History } from './Replay'
import { Summary, Workload, RunForm } from './Workload'
import { Evidence } from './Evidence'

const Cluster = lazy(() => import('./Cluster'))

export function App({
  hashes,
}: {
  hashes: Awaited<ReturnType<typeof integrity>>
}) {
  const {
    adapter,
    p,
    view,
    runId,
    node,
    shareState,
    truth,
    setTruth,
    seek,
    clock,
    navigate,
    scrub,
    select,
    setScenario,
    share,
    href,
  } = useReplay(hashes)
  const [newRun, setNewRun] = useState(false)
  const [filter, setFilter] = useState('')
  const [action, setCamera] = useState<CameraAction>({
    kind: 'reset',
    nonce: 0,
  })
  const setAction = (kind: CameraAction['kind']) =>
    setCamera((a) => ({ kind, nonce: a.nonce + 1 }))
  const anchors = [
    ['operations', 'Operations'],
    ['workload', 'Workloads'],
    ['analysis', 'Analysis'],
    ['cluster', 'Cluster'],
  ]
  const valid = adapter.hasRun(runId)
  const info = useRef<HTMLDialogElement>(null)
  const playback = (
    <Playback
      p={p}
      clock={clock}
      next={adapter.nextGroundReport()}
      scrub={scrub}
      seek={seek}
      setScenario={setScenario}
    />
  )
  const historyPanel = <History p={p} truth={truth} setTruth={setTruth} />
  return (
    <>
      <header className="topbar">
        <a
          className="brand"
          href={href('operations')}
          onClick={(e) => navigate(e, 'operations')}
        >
          <span className="brand-icon">
            <Orbit size={23} />
          </span>{' '}
          Relay<span className="brand-slash">/</span>
          <small>ORBITAL COMPUTE</small>
        </a>
        <nav aria-label="Main navigation">
          {anchors.map(([value, label]) => (
            <a
              key={value}
              href={href(value)}
              aria-current={
                (view === 'fleet' ? 'operations' : view) === value
                  ? 'page'
                  : undefined
              }
              onClick={(e) => navigate(e, value)}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="header-right">
          {view !== 'cluster' && (
            <>
              <span className="header-time">
                <Clock3 size={15} />
                {stamp(p.t)}
              </span>
              <Status tone="cyan">Simulation</Status>
            </>
          )}
          <ButtonIcon
            label="About this simulation"
            onClick={() => {
              clock.setPlaying(false)
              info.current?.showModal()
            }}
          >
            <CircleHelp size={17} />
          </ButtonIcon>
        </div>
      </header>
      {!valid && view === 'workload' ? (
        <main className="page narrow">
          <h1>Run {runId} could not be found</h1>
          <p>Open the reference fixture to continue.</p>
          <a
            href={href('workload', '042')}
            onClick={(e) => navigate(e, 'workload', '042')}
          >
            Open run 042 <ArrowRight size={16} />
          </a>
        </main>
      ) : view === 'cluster' ? (
        <Suspense fallback={<main className="page" />}>
          <Cluster />
        </Suspense>
      ) : view === 'evidence' ? (
        <Evidence />
      ) : view === 'operations' || view === 'fleet' ? (
        <Dashboard
          key={view}
          initialCompute={view === 'fleet'}
          p={p}
          node={node}
          select={select}
          globe={
            <Topology
              p={p}
              selected={node}
              select={select}
              action={action}
              setAction={setAction}
              pace={clock.playing ? 1000 / clock.speed : null}
            />
          }
          inspector={(openGlobe) => (
            <Inspector
              p={p}
              node={node}
              focus={() => {
                setAction('focus')
                openGlobe()
              }}
            />
          )}
          chart={<Sparkline p={p} node={node} />}
          history={(filter) => (
            <History p={p} truth={truth} setTruth={setTruth} filter={filter} />
          )}
          playback={playback}
          workload={<Workload p={p} />}
          share={share}
          shareState={shareState}
          playing={clock.playing}
          toggle={() => {
            if (p.t === 55) seek(0)
            clock.setPlaying(!clock.playing)
          }}
        />
      ) : view === 'analysis' ? (
        <main className="page">
          <div className="page-heading">
            <h1>Incident analysis</h1>
            <input
              type="search"
              aria-label="Filter incident events"
              placeholder="Filter events"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          {playback}
          <History p={p} truth={truth} setTruth={setTruth} filter={filter} />
        </main>
      ) : (
        <main className="page">
          <div className="page-heading">
            <div>
              <p className="eyebrow">
                <span />
                CUSTOMER DELIVERY
                <span className="breadcrumb-divider">/</span> RUN {p.id}
              </p>
              <h1>Workload {p.id}</h1>
              <p className="subtitle">
                Screening v1 · Onboard imagery to verified result
              </p>
            </div>
            <div className="page-actions">
              <button className="secondary" onClick={share}>
                <Link2 size={16} /> Share
              </button>
              {view === 'workload' && (
                <button className="primary" onClick={() => setNewRun(true)}>
                  New run <ArrowUpRight size={16} />
                </button>
              )}
              {shareState && (
                <output className="share-status">{shareState}</output>
              )}
            </div>
          </div>
          <div role="status" className="sr-only">
            {p.ground
              ? `Ground contact available. Current owner ODC-${p.owner}.`
              : 'Ground contact offline. Current owner unknown.'}{' '}
            {p.verification === 'verified'
              ? 'Fixture integrity verified.'
              : p.verification === 'failed'
                ? 'Integrity check failed.'
                : ''}
          </div>
          <div className="summary-grid" aria-label="Ground summary">
            <Summary
              icon={<Radio size={17} />}
              label="Ground contact"
              value={p.ground ? 'Connected' : 'Offline'}
              detail={
                p.ground
                  ? 'Gateway receiving telemetry'
                  : 'Simulated ground route unavailable'
              }
              tone={p.ground ? 'mint' : 'amber'}
            />
            <Summary
              icon={<Satellite size={17} />}
              label="Workload owner"
              value={p.owner ? 'ODC-' + p.owner : 'Current owner unknown'}
              detail={
                p.owner
                  ? `Screening v1 · Epoch ${p.epoch}`
                  : `Last known ODC-${p.lastOwner} · ${stamp(p.last)}`
              }
              tone={p.owner ? 'cyan' : 'amber'}
            />
            <Summary
              icon={<Layers3 size={17} />}
              label="Confirmed tiles"
              value={
                <>
                  {p.completed} <small>/ 120</small>
                </>
              }
              detail={
                p.completed === 120
                  ? 'Screening complete'
                  : 'Screening v1 · Ground confirmation'
              }
              progress={p.completed / 120}
            />
            <Summary
              icon={<Clock3 size={17} />}
              label="Observation age"
              value={`${p.age} s`}
              detail={`${p.age ? 'Last sample' : 'Observed'} at ${stamp(p.last)}`}
              tone={p.age ? 'amber' : 'mint'}
            />
          </div>
          <Workload p={p} />
          {playback}
          {historyPanel}
          <footer>
            <span>
              <Orbit size={16} /> Relay · Independent portfolio simulation
            </span>
            <a href={href('evidence')} onClick={(e) => navigate(e, 'evidence')}>
              Assumptions and sources <ArrowUpRight size={15} />
            </a>
          </footer>
        </main>
      )}
      <dialog
        ref={info}
        className="info-sheet"
        aria-label="About this simulation"
      >
        <ButtonIcon
          label="Close information"
          onClick={() => info.current?.close()}
        >
          <X size={18} />
        </ButtonIcon>
        <Evidence embedded />
      </dialog>
      {newRun && (
        <RunForm
          scenario={p.scenario}
          cancel={() => setNewRun(false)}
          submit={(key, spec) => {
            const id = adapter.createRun(key, {
              scratchGB: spec,
              scenario: p.scenario,
            })
            navigate(null, 'workload', id, 0)
            setNewRun(false)
          }}
        />
      )}
    </>
  )
}
