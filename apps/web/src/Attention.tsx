import { useRef } from 'react'
import { Bell, ArrowUpRight, X } from 'lucide-react'
import { stamp } from '../../../packages/contracts'
import type { Projection } from '../../../packages/domain/replay'
import { assess, type Finding } from './priorities'
import './attention.css'

export function Attention({
  p,
  open,
  panels,
}: {
  p: Projection
  open: (item: Finding) => void
  panels: string[]
}) {
  const popover = useRef<HTMLElement>(null)
  const findings = assess(p)
  const active = findings.filter((item) => item.level !== 'Info')
  // Keep routine delivery progress accessible alongside lower-urgency watches.
  const notice = findings.find((item) => item.level !== 'Watch') ?? findings[0]
  function inspect(item: Finding) {
    popover.current?.hidePopover()
    open(item)
  }
  return (
    <div className="attention">
      <button
        className="attention-trigger"
        popoverTarget="operator-attention"
        aria-label={'Operator attention, ' + active.length + ' active'}
        data-level={active[0]?.level}
        title="Operator attention"
      >
        <Bell size={14} /> Attention <b>{active.length}</b>
      </button>
      <span className="sr-only" aria-live="polite">
        {active.map((i) => i.level + ' ' + i.id).join(', ') ||
          'No active issues'}
      </span>
      {notice && (
        <button
          className={
            'decision ' +
            (notice.level === 'Critical'
              ? 'danger'
              : notice.level === 'Info'
                ? 'cyan'
                : 'amber')
          }
          onClick={() => inspect(notice)}
        >
          {notice.label} ↗
        </button>
      )}
      <aside
        popover="auto"
        ref={popover}
        id="operator-attention"
        aria-label="Operator attention"
      >
        <header>
          <div>
            <h2>Operator attention</h2>
            <small>
              Run {p.id} · {stamp(p.t)} · Ground reports
            </small>
          </div>
          <button
            aria-label="Close attention"
            popoverTarget="operator-attention"
            popoverTargetAction="hide"
          >
            <X size={18} />
          </button>
        </header>
        {!active.length && (
          <p className="quiet">
            No current warnings or risks in received telemetry.
          </p>
        )}
        {findings.map((item) => (
          <article key={item.id} data-level={item.level}>
            <div>
              <span>{item.level}</span>
              <h3>{item.label}</h3>
            </div>
            <p>{item.evidence}</p>
            <p>{item.action}</p>
            <button onClick={() => inspect(item)}>
              Inspect {panels[item.panel]} <ArrowUpRight size={14} />
            </button>
          </article>
        ))}
        <footer>Advisory only · No commands are sent</footer>
      </aside>
    </div>
  )
}
