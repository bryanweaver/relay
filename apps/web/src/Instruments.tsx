/*! Greeble Systems · MIT License · https://labs.sntx.co/greeble-systems/LICENSE.txt */
// Scale ticks adapted for SVG. Copyright (c) 2026 Taylor Allen.
import { useState } from 'react'
import { names, replayNetwork, station } from '../../../packages/domain/network'
import { stamp } from '../../../packages/contracts'
import {
  outputBytes,
  rate,
  type Projection,
} from '../../../packages/domain/replay'
import './instruments.css'

function point(value: number, r: number) {
  const angle = Math.PI * (0.8 + (1.4 * value) / 100)
  return [65 + r * Math.cos(angle), 63 + r * Math.sin(angle)]
}
const ticks = Array.from({ length: 51 }, (_, i) => {
  const [x1, y1] = point(i * 2, i % 5 ? 55 : 49)
  const [x2, y2] = point(i * 2, 60)
  return (
    <line
      key={i}
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={i <= 10 ? 'var(--amber)' : i % 5 ? '#56718a' : '#c7e1ef'}
      strokeWidth={i % 5 ? 1 : 2}
    />
  )
})
const arc =
  'M' + point(0, 44).join(' ') + ' A44 44 0 1 1 ' + point(100, 44).join(' ')
export function PowerDial({ power, age }: { power: number; age: number }) {
  const [x, y] = point(power, 44)
  return (
    <figure
      className="power-dial"
      data-stale={!!age}
      aria-label={
        'Power headroom ' +
        power +
        '%, ' +
        (age ? age + ' seconds old' : 'current') +
        ', migration threshold 20%'
      }
    >
      <svg viewBox="0 0 130 108" aria-hidden="true">
        {ticks}
        <g className="dial-numbers">
          {[0, 20, 40, 60, 80, 100].map((v) => {
            const [a, b] = point(v, 69)
            return (
              <text
                key={v}
                x={a}
                y={b}
                textAnchor="middle"
                dominantBaseline="middle"
                fill={v === 20 ? 'var(--amber)' : 'var(--muted)'}
                fontSize={7}
              >
                {v}
              </text>
            )
          })}
        </g>
        <path d={arc} stroke="#233c50" strokeWidth="7" fill="none" />
        <path
          d={arc}
          stroke={power < 20 ? 'var(--amber)' : 'currentColor'}
          strokeWidth="7"
          fill="none"
          pathLength="100"
          strokeDasharray={power + ' 100'}
        />
        <circle cx={x} cy={y} r="4" fill="white" stroke="#122635" />
        <text
          x="65"
          y="72"
          textAnchor="middle"
          fill="currentColor"
          fontSize="26"
          fontWeight="700"
        >
          {power}%
        </text>
        <text
          x="65"
          y="98"
          textAnchor="middle"
          fontSize="12"
          fill="var(--muted)"
        >
          PWR
        </text>
      </svg>
    </figure>
  )
}

export function RelayPath({ p, route }: { p: Projection; route: number[] }) {
  const known = p.peer === true && route.length > 1
  const label =
    p.peer === null ? 'Predicted' : known ? 'Available' : 'Unavailable'
  return (
    <figure
      className="relay-path"
      data-confirmed={known}
      aria-label={
        label + ' peer route ' + route.map((i) => names[i]).join(' to ')
      }
    >
      <figcaption>
        <span>Peer route</span>
        <b>
          {label}
          {known ? ' · ' + (route.length - 1) + ' hops' : ''}
        </b>
      </figcaption>
      <ol>
        {route.map((i) => (
          <li key={i} title={names[i]}>
            <i />
            {i === 0
              ? 'ODC-A'
              : i === 1
                ? 'ODC-B'
                : names[i].replace('AETHER-', 'R')}
          </li>
        ))}
      </ol>
    </figure>
  )
}
function Register({
  label,
  value,
  tone = '',
}: {
  label: string
  value: string
  tone?: string
}) {
  return (
    <div className="register">
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
    </div>
  )
}
export function LinkDetails({ p, route }: { p: Projection; route: number[] }) {
  const net = replayNetwork(p.t)
  const [selected, setSelected] = useState<number | null>(null)
  const index = selected !== null && selected < route.length ? selected : 0
  const id = route[index]
  const distance = (a: number, b: number) =>
    Math.hypot(...net.points[a].map((v, i) => v - net.points[b][i]))
  const lengths = route.slice(1).map((b, i) => distance(route[i], b))
  const total = lengths.reduce((sum, d) => sum + d, 0)
  const remaining = (outputBytes - p.bytes) / 1e6
  const confirmed = p.peer === true && lengths.length > 0
  const groundRoute = p.owner ? net.down[Number(p.owner === 'B')] : []
  return (
    <section className="link-details instrument-rack" data-lit={confirmed}>
      <header className="rack-heading">
        <strong>Intersatellite circuit</strong>
        <span className={confirmed ? 'mint' : 'amber'}>
          {p.peer === null
            ? 'Predicted · peer status unknown'
            : confirmed
              ? 'Peer available'
              : 'Peer unavailable'}
        </span>
      </header>
      <div className="registers">
        <Register
          label="Ground"
          value={p.ground ? 'Online' : 'Offline'}
          tone={p.ground ? 'mint' : 'amber'}
        />
        <Register label="Last report" value={stamp(p.last)} />
        <Register
          label="Path length"
          value={total ? Math.round(total).toLocaleString() + ' km' : '—'}
        />
        <Register
          label="Light time"
          value={total ? (total / 299.792458).toFixed(1) + ' ms' : '—'}
        />
      </div>
      <div className="rack-plate">
        <div className="plate-tag">
          01 / Modeled path · {lengths.length} hops
        </div>
        <ol>
          {route.map((i, j) => (
            <li key={i}>
              <button aria-pressed={index === j} onClick={() => setSelected(j)}>
                <span>
                  {i < 2 ? 'Compute ' + (i ? 'B' : 'A') : 'Relay ' + j}
                </span>
                <strong>{names[i]}</strong>
                <i aria-hidden="true" />
              </button>
              {j < lengths.length && (
                <div className="wire">
                  <span>{Math.round(lengths[j]).toLocaleString()} km</span>
                </div>
              )}
            </li>
          ))}
        </ol>
        {id !== undefined && (
          <div className="node-probe">
            <b>{names[id]}</b>
            <span>Visible peers</span>
            {net.edges[id].map((i) => names[i]).join(' · ') || 'None'}
            <span>Houston</span>
            {net.contacts.includes(id) ? 'Above mask' : 'Below mask'}
          </div>
        )}
      </div>
      <div className="rack-plate">
        <div className="plate-tag">02 / Ground return · 10° elevation mask</div>
        <div className="ground-circuit">
          {p.ground
            ? groundRoute
                .slice()
                .reverse()
                .map((i) => (i === station ? 'Ground' : names[i]))
                .join(' → ')
            : 'Ground disconnected · last report ' + p.age + ' s ago'}
        </div>
        <div
          className="ack-strip"
          aria-label={p.bytes / 1e6 + ' MB acknowledged'}
        >
          {Array.from({ length: Math.ceil(outputBytes / rate) }, (_, i) => (
            <i key={i} data-on={p.bytes >= (i + 1) * rate} />
          ))}
        </div>
        <div className="rack-heading">
          <span>{p.bytes / 1e6} MB acknowledged</span>
          <span>{p.ground ? '8 MB/s capacity' : 'Transfer paused'}</span>
        </div>
      </div>
      {p.completed === 120 && (
        <div className="registers">
          <Register label="Remaining" value={remaining + ' MB'} />
          <Register
            label="At capacity"
            value={Math.ceil((remaining * 1e6) / rate) + ' s'}
          />
          <Register label="Window left" value={p.contact.seconds + ' s'} />
          <Register
            label={p.ground ? 'Time margin' : 'If restored now'}
            value={
              p.contact.seconds - Math.ceil((remaining * 1e6) / rate) + ' s'
            }
            tone={p.ground ? 'cyan' : 'amber'}
          />
        </div>
      )}
      <p>
        Choose a spacecraft to inspect its sight lines. Distance and one-way
        light time use orbital geometry only. The model excludes processing and
        queue delays.
      </p>
    </section>
  )
}

type Field = 'freeMB' | 'power'
function Trace({
  p,
  node,
  field,
  cursor,
}: {
  p: Projection
  node: string
  field: Field
  cursor: number
}) {
  const power = field === 'power'
  const values = p.history.map(
    (row) => row.nodes?.find((n) => n.node === node)?.[field],
  )
  const max = power ? 100 : 4000
  const y = (v: number) => 85 - (80 * v) / max
  const fmt = (v: number) => (power ? v + '%' : v / 1000 + ' GB')
  const v = values[cursor]
  const caption = power ? 'Power headroom' : 'Scratch free'
  const path = values
    .map((n, i) =>
      n === undefined
        ? ''
        : (values[i - 1] === undefined ? 'M' : 'L') + i * 12 + ' ' + y(n),
    )
    .join(' ')
  return (
    <div className="trace">
      <div className="rack-heading">
        <span>{caption}</span>
        <b className={v === undefined || (power && v < 20) ? 'amber' : 'cyan'}>
          {v === undefined ? 'No report' : fmt(v)}
        </b>
      </div>
      <div className="trace-grid">
        <div className="axis">
          <span>{fmt(max)}</span>
          <span>{fmt(max / 2)}</span>
          <span>0</span>
        </div>
        <svg
          viewBox="0 0 660 90"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            caption +
            ' at ' +
            stamp(cursor) +
            ': ' +
            (v === undefined ? 'No report' : fmt(v))
          }
        >
          {Array.from({ length: 56 }, (_, i) => (
            <path
              key={i}
              d={'M' + 12 * i + ' 85v-' + (i % 5 === 0 ? 80 : 4)}
              stroke={i % 5 === 0 ? '#223c50' : '#567087'}
            />
          ))}
          {[5, 25, 45, 65, 85].map((h) => (
            <path key={h} d={'M0 ' + h + 'H660'} stroke="#233b50" />
          ))}
          {power && (
            <path d="M0 69H660" stroke="var(--amber)" strokeDasharray="5 5" />
          )}
          {p.age > 0 && (
            <rect
              x={12 * p.last}
              width={12 * p.age}
              y="5"
              height="80"
              fill="#ffbf7014"
            />
          )}
          <path
            d={path}
            fill="none"
            stroke={power ? 'var(--cyan)' : 'var(--mint)'}
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <path d={'M' + cursor * 12 + ' 0V90'} stroke="#e8f0ff" />
          {v !== undefined && (
            <circle cx={cursor * 12} cy={y(v)} r={3.5} fill="white" />
          )}
        </svg>
      </div>
    </div>
  )
}

export function Telemetry({
  p,
  node,
  powerOnly = false,
}: {
  p: Projection
  node: string
  powerOnly?: boolean
}) {
  const [pin, setPin] = useState<number | null>(null)
  const cursor = pin === null || pin > p.t ? p.t : pin
  const sample = p.history[cursor].nodes?.find((n) => n.node === node)
  const margin = sample ? sample.power - 20 : null
  return (
    <section className="instrument-rack telemetry-strip">
      <header className="rack-heading">
        <strong>ODC-{node} · sample inspection</strong>
        <button aria-pressed={pin === null} onClick={() => setPin(null)}>
          Follow replay
        </button>
      </header>
      <div className="registers">
        <Register label="Cursor" value={stamp(cursor)} />
        <Register
          label="Power headroom"
          value={sample ? sample.power + '%' : '—'}
        />
        <Register
          label="To 20% limit"
          value={
            margin === null ? '—' : (margin > 0 ? '+' : '') + margin + ' pp'
          }
          tone={margin !== null && margin < 0 ? 'amber' : ''}
        />
        <Register
          label="Sample"
          value={!sample ? 'Missing' : cursor === p.t ? 'Current' : 'History'}
          tone={!sample ? 'amber' : 'mint'}
        />
      </div>
      <div className="rack-plate">
        <Trace p={p} field="power" cursor={cursor} node={node} />
        {!powerOnly && (
          <Trace p={p} field="freeMB" cursor={cursor} node={node} />
        )}
        <div className="inspect-scale">
          <input
            type="range"
            aria-label="Inspect telemetry sample"
            aria-valuetext={stamp(cursor)}
            min="0"
            max="55"
            value={cursor}
            onChange={(e) => setPin(Math.min(e.target.valueAsNumber, p.t))}
          />
          <div>
            {[0, 10, 20, 30, 40, 50, 55].map((t) => (
              <span key={t} style={{ left: (t / 55) * 100 + '%' }}>
                {t}s
              </span>
            ))}
          </div>
        </div>
      </div>
      <p>
        Move the cursor to inspect received history without seeking the replay.
        Amber shading marks missing reports. Margin is in percentage points.
      </p>
    </section>
  )
}
