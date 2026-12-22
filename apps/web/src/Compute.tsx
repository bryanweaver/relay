import {
  Activity,
  Database,
  Layers3,
  LocateFixed,
  Radio,
  Satellite,
  SignalHigh,
  Zap,
} from 'lucide-react'
import { stamp, type NodeId } from '../../../packages/contracts'
import { type Projection } from '../../../packages/domain/replay'
import { ButtonIcon, Status } from './Controls'

export function Sparkline({
  p,
  node,
  compact = false,
}: {
  p: Projection
  node: NodeId
  compact?: boolean
}) {
  const points = p.history.map((s) => ({
    t: s.t,
    power: s.nodes?.find((n) => n.node === node)?.power,
  }))
  const first = p.t - 59
  let pen = false
  const d = points
    .map((s) => {
      if (s.power === undefined) {
        pen = false
        return ''
      }
      const prefix = pen ? 'L' : 'M'
      pen = true
      return `${prefix}${((s.t - first) * 276) / 59},${53 - s.power * 0.49}`
    })
    .join(' ')
  const recent = points.at(-1)?.power
  // The meter above it carries the value, so the card shows only the shape.
  if (compact)
    return (
      <svg
        className="mini-trend"
        viewBox="0 0 276 58"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 43.2 H276" className="threshold" />
        <path d={d} className="spark" />
      </svg>
    )
  return (
    <div className="chart">
      <div className="chart-title">
        <span>POWER HEADROOM</span>
        <span>60 s · %</span>
      </div>
      <svg
        viewBox="0 0 276 58"
        role="img"
        aria-label={
          recent === undefined
            ? `Power sample unavailable now. Last observation at ${stamp(p.last)}.`
            : `Latest power headroom ${recent} percent. Blank areas indicate no measurement.`
        }
      >
        {[9, 29, 49].map((y) => (
          <path key={y} d={`M0 ${y} H276`} className="chart-grid" />
        ))}
        <path d="M0 43.2 H276" className="threshold" />
        <path d={d} className="spark" />
        {recent !== undefined && (
          <circle cx={276} cy={53 - recent * 0.49} r={2.6} fill="#65D8FF" />
        )}
      </svg>
      <div className="chart-title">
        <span>{first < 0 ? 'Before run' : stamp(first)}</span>
        <span>{stamp(p.t)}</span>
      </div>
    </div>
  )
}
export function Inspector({
  p,
  node,
  focus,
}: {
  p: Projection
  node: NodeId
  focus: () => void
}) {
  const sample = p.nodes.find((n) => n.node === node)!
  return (
    <section className="inspector panel" aria-label="Node inspector">
      <div className="section-head">
        <div>
          <Activity size={17} />
          <h2>Node inspector</h2>
        </div>
        <ButtonIcon label="Focus node" onClick={focus}>
          <LocateFixed size={17} />
        </ButtonIcon>
      </div>
      <div className="inspector-inner">
        <div className="node-heading">
          <span className="fleet-icon">
            <Satellite size={20} />
          </span>
          <div>
            <h3>ODC-{node}</h3>
            <span>Orbital Data Center node</span>
          </div>
          <Status tone={p.age ? 'amber' : 'mint'}>
            {p.age ? 'Stale' : 'Fresh'}
          </Status>
        </div>
        <dl className="metrics">
          <div>
            <dt>
              <Zap size={15} /> Power headroom
            </dt>
            <dd>{sample.power}%</dd>
          </div>
          <div>
            <dt>
              <Database size={15} /> Scratch available
            </dt>
            <dd>{sample.freeMB / 1000} / 4 GB</dd>
          </div>
          <div>
            <dt>
              <Layers3 size={15} /> Observed workload
            </dt>
            <dd>
              {p.lastOwner === node && p.last < 51 ? 'Screening v1' : '—'}
            </dd>
          </div>
          <div>
            <dt>
              <SignalHigh size={15} /> Peer link
            </dt>
            <dd>
              {p.peer === null
                ? `Unknown · was ${p.lastPeer ? 'up' : 'down'}`
                : p.peer
                  ? 'Available'
                  : 'Unavailable'}
            </dd>
          </div>
        </dl>
        <Sparkline p={p} node={node} />
        <p className="provenance">
          <Radio size={14} /> Ground telemetry{' '}
          <span>
            {stamp(p.last)} · {p.age} s old
          </span>
        </p>
      </div>
    </section>
  )
}
