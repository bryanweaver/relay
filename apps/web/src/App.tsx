import { Dashboard } from './Dashboard'
import { lazy, Suspense, useRef, useState } from 'react'
import { useReplay } from './useReplay'
import { ArrowRight, CircleHelp, Clock3, Orbit, X } from 'lucide-react'
import type { NodeId } from '../../../packages/contracts'
import { pass } from '../../../packages/domain/network'
import { integrity } from '../../../packages/domain/replay'
import { Topology, type CameraAction } from './Topology'
import { ButtonIcon, Status } from './Controls'
import { Inspector } from './Compute'
import { Playback, History } from './Replay'
import { Workload, RunForm } from './Workload'
import { Evidence } from './Evidence'

const Cluster = lazy(() => import('./Cluster'))

// Older links to separate pages open the matching panel instead.
const startPanel: Record<string, number> = {
  operations: -1,
  fleet: 0,
  workload: 3,
  analysis: 4,
}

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
  const [action, setCamera] = useState<CameraAction>({
    kind: 'reset',
    nonce: 0,
  })
  const setAction = (kind: CameraAction['kind']) =>
    setCamera((a) => ({ kind, nonce: a.nonce + 1 }))
  const anchors = [
    ['operations', 'Operations'],
    ['cluster', 'Cluster'],
  ]
  // The spacecraft the globe camera follows, or null for the whole orbit.
  const [focus, setFocus] = useState<number | null>(null)
  const pick = (id: NodeId) => {
    select(id)
    if (focus !== null) setFocus(id === 'A' ? 0 : 1)
  }
  const at = new Date(pass + p.t * 1000).toISOString()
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
                view === value || (value === 'operations' && view in startPanel)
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
              <time
                className="header-time"
                dateTime={at}
                title="Mission time of the recorded pass, in UTC"
              >
                <Clock3 size={15} />
                <span>{at.slice(0, 10)}</span> {at.slice(11, 19)} UTC
              </time>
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
      ) : (
        <Dashboard
          startPanel={startPanel[view] ?? -1}
          p={p}
          node={node}
          select={pick}
          globe={
            <Topology
              p={p}
              selected={node}
              select={select}
              focus={focus}
              setFocus={setFocus}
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
                setFocus(node === 'A' ? 0 : 1)
                setAction('focus')
                openGlobe()
              }}
            />
          )}
          history={(filter) => (
            <History p={p} truth={truth} setTruth={setTruth} filter={filter} />
          )}
          playback={playback}
          workload={<Workload p={p} newRun={() => setNewRun(true)} />}
          share={share}
          shareState={shareState}
          playing={clock.playing}
          toggle={() => {
            if (p.t === 55) seek(0)
            clock.setPlaying(!clock.playing)
          }}
        />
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
