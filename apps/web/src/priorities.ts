import {
  outputBytes,
  rate,
  type Projection,
} from '../../../packages/domain/replay'
import { stamp, type NodeId } from '../../../packages/contracts'

const rank = { Critical: 0, Warning: 1, Watch: 2, Info: 3 }
export type Finding = {
  id: string
  level: keyof typeof rank
  label: string
  evidence: string
  action: string
  panel: 0 | 2 | 3 | 4 | 5
  node?: NodeId
}

// The ground view is the sole input. Rebuilding each tick also clears future
// findings on rewind and keeps the same result for direct links and playback.
export function assess(p: Projection): Finding[] {
  const items: Finding[] = []
  const add = (item: Finding) => items.push(item)
  const left = outputBytes - p.bytes
  const required = Math.ceil(left / rate)
  const slack = p.contact.seconds - required
  const last = stamp(p.last)
  if (p.verification === 'failed' || p.verification === 'unverified') {
    const failed = p.verification === 'failed'
    add({
      id: 'integrity',
      level: failed ? 'Critical' : 'Warning',
      label: failed
        ? 'Block release · digest mismatch'
        : 'Hold release · unverified',
      evidence: failed
        ? 'The received fixture differs from the trusted SHA-256 digest.'
        : 'Digest verification was unavailable. No receipt was issued.',
      action: failed
        ? 'Keep the result quarantined. Review the transfer before requesting a fresh copy.'
        : 'Check the browser’s verification support before releasing the result.',
      panel: 4,
    })
  }
  if (
    p.completed === 120 &&
    left > 0 &&
    p.contact.margin !== null &&
    slack <= 0
  ) {
    add({
      id: 'window',
      level: slack < 0 ? 'Critical' : 'Warning',
      label: slack < 0 ? 'Contact too short' : 'No transfer margin',
      evidence: `${required} s needed at full capacity with ${p.contact.seconds} s remaining, even if service is available immediately.`,
      action:
        'Preserve the acknowledged offset and plan another contact window.',
      panel: 2,
    })
  }
  if (!p.ground) {
    add({
      id: 'contact',
      level: 'Warning',
      label:
        p.completed === 120
          ? 'Paused · ' + left / 1e6 + ' MB left'
          : 'Stale · inspect last report',
      evidence:
        `Last contact ${last}, ${p.age} s ago. ` +
        (p.completed === 120
          ? `${p.bytes / 1e6} MB acknowledged. If restored now, the estimated margin is ${slack} s.`
          : `ODC-${p.lastOwner} last reported ${p.completed} of 120 tiles. Current ownership is unknown.`),
      action:
        p.completed === 120
          ? 'Check the receiver offset on reconnect before resuming.'
          : 'Wait for a fresh ownership report before retrying the job.',
      panel: 2,
    })
  }
  if (p.ground && p.owner && p.completed < 120) {
    const owner = p.nodes.find((n) => n.node === p.owner)
    if (owner) {
      const recent = p.history
        .slice(-5)
        .map((row) => row.nodes?.find((n) => n.node === p.owner)?.power)
      const slope =
        recent.length === 5 && recent.every((v) => v !== undefined)
          ? (owner.power - recent[0]!) / 4
          : 0
      const crossing =
        slope < 0 ? Math.floor((owner.power - 20) / -slope) + 1 : Infinity
      if (owner.power < 20)
        add({
          id: 'power',
          level: 'Warning',
          label: 'Owner power below limit',
          node: p.owner,
          panel: 3,
          evidence: `ODC-${p.owner} has ${owner.power}% headroom against the 20% trigger.`,
          action: 'Check whether a peer can take the remaining work.',
        })
      else if (crossing <= 15)
        add({
          id: 'trend',
          level: 'Watch',
          label: `Power risk in ~${crossing} s`,
          node: p.owner,
          panel: 3,
          evidence: `ODC-${p.owner} has ${owner.power}% headroom. Five reports show a decline of ${(-slope).toFixed(1)} percentage points/s. If sustained, headroom falls below 20% around ${stamp(p.t + crossing)}.`,
          action:
            'Check peer availability and scratch space before the threshold is reached.',
        })
      if (p.peer === false)
        add({
          id: 'peer',
          level: 'Warning',
          label: 'No handoff route',
          evidence: 'The active node cannot reach its peer.',
          action:
            'Inspect relay connectivity and keep the current owner until a peer acknowledges.',
          panel: 2,
        })
    }
  }
  const deferred = p.events.find((e) => e.kind === 'migration.deferred')
  if (deferred)
    add({
      id: 'deferred',
      level: 'Watch',
      label: 'Handoff was deferred',
      evidence: `Observed ${stamp(deferred.observed)}, received ${stamp(deferred.received)}. ${deferred.detail}`,
      action:
        'Review continuity before scheduling the next run. This event describes the earlier outage.',
      panel: 5,
    })
  if (p.ground)
    for (const n of p.nodes) {
      if (n.power < 20 && (p.completed === 120 || n.node !== p.owner))
        add({
          id: 'reserve-' + n.node,
          level: 'Watch',
          label: 'ODC-' + n.node + ' · low reserve',
          node: n.node,
          panel: 3,
          evidence: `${n.power}% headroom at ${last}. ${p.completed === 120 ? 'Screening is complete.' : 'This node is on standby.'}`,
          action:
            'Check power recovery before assigning new work to this node.',
        })
    }
  if (p.receipt) {
    const start = p.events.find((e) => e.kind === 'run.accepted')
    const finish = p.events.find((e) => e.kind === 'verification.finished')
    add({
      id: 'receipt',
      level: 'Info',
      label:
        start && finish
          ? 'Verified in ' + (finish.received - start.received) + ' s'
          : 'View receipt',
      evidence:
        'The fixture digest matched. The elapsed time runs from ground acceptance to verification.',
      action: 'Review or download the verification receipt.',
      panel: 4,
    })
  } else if (p.verification === 'pending')
    add({
      id: 'pending',
      level: 'Info',
      label: 'Checking integrity',
      evidence: 'All modeled bytes have arrived.',
      action: 'Wait for verification before using the result.',
      panel: 4,
    })
  else if (p.ground && p.completed === 120 && left > 0 && slack > 0)
    add({
      id: 'transfer',
      level: 'Info',
      label: `${left / 1e6} MB left · ${required} s at capacity`,
      evidence: `${slack} s of estimated margin at ${rate / 1e6} MB/s without further interruption.`,
      action: 'Monitor acknowledged bytes until delivery completes.',
      panel: 2,
    })
  return items.sort((a, b) => rank[a.level] - rank[b.level])
}
