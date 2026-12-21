import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownToLine,
  Check,
  FileCheck2,
  Layers3,
  TriangleAlert,
  X,
} from 'lucide-react'
import { scenarioNames, type Scenario } from '../../../packages/contracts'
import { type Projection } from '../../../packages/domain/replay'
import { ButtonIcon, Status } from './Controls'

const mb = (n: number) => n / 1e6
const compact = (n: number | null) => (n === null ? 'Unknown' : `${mb(n)} MB`)
export function Summary({
  icon,
  label,
  value,
  detail,
  tone,
  progress,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  detail: string
  tone?: string
  progress?: number
}) {
  return (
    <section className="summary panel">
      <div className="summary-label">
        {icon}
        {label}
      </div>
      <strong className={tone ?? ''}>{value}</strong>
      <span>{detail}</span>
      {progress !== undefined && (
        <div className="progress-line" aria-hidden="true">
          <i style={{ width: `${progress * 100}%` }} />
        </div>
      )}
    </section>
  )
}
export function Workload({ p }: { p: Projection }) {
  const label = {
    waiting: p.bytes ? 'Transfer in progress' : 'Awaiting artifact',
    pending: 'Verification pending',
    verified: 'Fixture integrity verified',
    failed: 'Integrity check failed',
    unverified: 'Fixture integrity unverified',
  }[p.verification]
  function download() {
    if (!p.receipt) return
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(p.receipt, null, 2)], {
        type: 'application/json',
      }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `relay-${p.id}-receipt.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <div className="work-grid">
      <section className="panel">
        <div className="section-head">
          <div>
            <Layers3 size={17} />
            <h2>Screening workload</h2>
          </div>
        </div>
        <div className="work-content">
          <h3>Screening v1</h3>
          <dl className="metrics">
            <div>
              <dt>Selected input</dt>
              <dd>120 onboard imagery tiles</dd>
            </div>
            <div>
              <dt>Modeled input</dt>
              <dd>2,400 MB</dd>
            </div>
            <div>
              <dt>Requested scratch quota</dt>
              <dd>{p.scratchGB} GB</dd>
            </div>
            <div>
              <dt>Confirmed processing</dt>
              <dd>{p.completed} / 120 tiles</dd>
            </div>
            <div>
              <dt>Modeled reduction</dt>
              <dd>{p.completed === 120 ? '98%' : 'Pending confirmation'}</dd>
            </div>
          </dl>
        </div>
      </section>
      <section className="panel">
        <div className="section-head">
          <div>
            <FileCheck2 size={17} />
            <h2>Artifact delivery</h2>
          </div>
        </div>
        <div className="work-content">
          <Status
            tone={
              p.verification === 'verified'
                ? 'mint'
                : p.verification === 'failed' || !p.ground
                  ? 'amber'
                  : 'cyan'
            }
          >
            {label}
          </Status>
          <h3>
            {mb(p.bytes)} <small>/ 48 MB returned</small>
          </h3>
          <progress
            max={48}
            value={mb(p.bytes)}
            aria-label="Returned modeled bytes"
          />
          <dl className="metrics">
            <div>
              <dt>Rate assumption</dt>
              <dd>{p.t >= 40 ? '8 MB/s useful throughput' : 'Unknown'}</dd>
            </div>
            <div>
              <dt>Window closes</dt>
              <dd>
                {p.t >= 40
                  ? `T+70 · ${p.contact.seconds} s available`
                  : 'Unknown'}
              </dd>
            </div>
            <div>
              <dt>Estimated transfer time</dt>
              <dd>
                {p.t >= 40
                  ? `${Math.ceil((48 - mb(p.bytes)) / 8)} s`
                  : 'Unknown'}
              </dd>
            </div>
            <div>
              <dt>Remaining capacity</dt>
              <dd>{compact(p.contact.capacity)}</dd>
            </div>
            <div>
              <dt>Margin after remaining bytes</dt>
              <dd>{compact(p.contact.margin)}</dd>
            </div>
          </dl>
          <p className="micro">
            {p.t < 40
              ? 'Contact estimate awaits reconciliation.'
              : p.ground
                ? 'Estimate assumes uninterrupted service.'
                : 'Conditional estimate · downlink paused.'}
          </p>
          {p.receipt && (
            <>
              <p>
                Verified artifact: {p.receipt.artifactBytes} UTF-8 bytes · tiles{' '}
                {p.receipt.tileIds.join(', ')}. Modeled transfer: 48 MB.
              </p>
              <button className="secondary" onClick={download}>
                <ArrowDownToLine size={16} /> Download synthetic receipt
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
export function RunForm({
  scenario,
  cancel,
  submit,
}: {
  scenario: Scenario
  cancel: () => void
  submit: (key: string, quota: number) => void
}) {
  const [error, setError] = useState('')
  const [value, setValue] = useState('3')
  const request = useRef(crypto.randomUUID?.() ?? String(Math.random()))
  const submitted = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  function confirm(event: FormEvent) {
    event.preventDefault()
    if (submitted.current) return
    try {
      submit(request.current, Number(value))
      submitted.current = true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create run.')
    }
  }
  return (
    <dialog ref={dialog} onCancel={cancel}>
      <form onSubmit={confirm} noValidate>
        <div className="section-head">
          <div>
            <Layers3 size={18} />
            <h2>New run</h2>
          </div>
          <ButtonIcon label="Close new run" onClick={cancel}>
            <X size={19} />
          </ButtonIcon>
        </div>
        <div className="work-content">
          <p>Screening v1 · {scenarioNames[scenario]}</p>
          <div
            className="quota-presets"
            role="group"
            aria-label="Scratch presets"
          >
            {[1, 3, 4].map((gb) => (
              <button
                type="button"
                key={gb}
                aria-pressed={value === String(gb)}
                onClick={() => {
                  setValue(String(gb))
                  setError('')
                }}
              >
                {gb} GB
              </button>
            ))}
          </div>
          <label htmlFor="quota">Requested scratch (GB)</label>
          <input
            autoFocus
            type="number"
            id="quota"
            min="1"
            max="5"
            step="1"
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              setError('')
            }}
            aria-invalid={!!error}
            aria-describedby="quota-help"
          />
          <p id="quota-help">Available scratch: 4 GB.</p>
          {error && (
            <p role="alert" className="amber">
              <TriangleAlert size={15} /> {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" className="secondary" onClick={cancel}>
              Cancel
            </button>
            <button className="primary" type="submit">
              <Check size={17} /> Confirm run
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}
