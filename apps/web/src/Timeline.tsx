import { memo } from 'react'
import type {
  Recording,
  StoredEvent,
} from '../../../packages/contracts/cluster'
import { outages } from './clusterClient'

const width = 1000
const lanes = { A: 34, B: 84, ground: 150 } as const
const height = 178

/**
 * Each line joins the moment a node did something to the moment ground
 * learned of it. An outage turns steep lines into a wide fan.
 */
export const Timeline = memo(function Timeline({
  events,
  links,
  actions,
  start,
  end,
  at,
}: {
  events: StoredEvent[]
  links: Recording['links']
  actions: Recording['actions']
  start: number
  end: number
  at: number
}) {
  const x = (time: number) =>
    ((Math.min(Math.max(time, start), end) - start) / (end - start)) * width
  const gaps = outages(links, 'a', end)
  const step = end - start > 150_000 ? 30_000 : 10_000
  const ticks = Array.from(
    { length: Math.floor((end - start) / step) + 1 },
    (_, i) => start + i * step,
  )
  const work = events.filter(
    (event) =>
      event.kind === 'tiles.committed' && Date.parse(event.receivedAt) <= at,
  )
  const transfers = events.filter(
    (event) =>
      event.kind === 'transfer.ack' && Date.parse(event.receivedAt) <= at,
  )
  return (
    <div className="timeline">
      <div className="timeline-names" aria-hidden="true">
        <span style={{ top: lanes.A }}>ODC-A</span>
        <span style={{ top: lanes.B }}>ODC-B</span>
        <span style={{ top: lanes.ground }}>Ground</span>
      </div>
      <div className="timeline-plot">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label="When each node committed work, joined to when ground received the report"
        >
          {gaps.map(([from, to]) => (
            <rect
              key={from}
              className="timeline-gap"
              x={x(from)}
              width={Math.max(0, x(Math.min(to, at)) - x(from))}
              y={0}
              height={height}
            />
          ))}
          {Object.values(lanes).map((y) => (
            <line key={y} className="timeline-lane" x2={width} y1={y} y2={y} />
          ))}
          {work.map((event) => {
            const y = lanes[event.source]
            const from = x(Date.parse(event.observedAt))
            const to = x(Date.parse(event.receivedAt))
            return (
              <g key={event.eventId} className={'node-' + event.source}>
                <line x1={from} y1={y} x2={to} y2={lanes.ground} />
                <line
                  className="mark"
                  x1={from}
                  x2={from}
                  y1={y - 7}
                  y2={y + 7}
                />
              </g>
            )
          })}
          {transfers.map((event) => {
            const left = x(Date.parse(event.receivedAt))
            return (
              <line
                key={event.eventId}
                className="transfer"
                x1={left}
                x2={left}
                y1={lanes.ground - 7}
                y2={lanes.ground + 7}
              />
            )
          })}
          {actions
            .filter((action) => Date.parse(action.at) <= at)
            .map((action) => {
              const left = x(Date.parse(action.at))
              return (
                <line
                  key={action.at}
                  className="timeline-action"
                  x1={left}
                  x2={left}
                  y2={height}
                />
              )
            })}
          <line className="timeline-now" x1={x(at)} x2={x(at)} y2={height} />
        </svg>
        {gaps[0] && at > gaps[0][0] && (
          <span
            className="timeline-label"
            style={{ left: x(gaps[0][0]) / 10 + '%' }}
          >
            No ground contact
          </span>
        )}
        <div className="timeline-ticks" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ left: x(tick) / 10 + '%' }}>
              {Math.round((tick - start) / 1000)}s
            </span>
          ))}
        </div>
      </div>
    </div>
  )
})
