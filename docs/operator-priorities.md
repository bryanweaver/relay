# What deserves an operator's attention?

Public research reviewed 18 December 2026. These are design hypotheses for an independent simulation. No Axiom operator interviews or internal procedures were available. Thresholds and response actions below are proposed for Relay only.

## Decisions on shift

| Who | Question | Evidence to show immediately | Response |
|---|---|---|---|
| Compute operator | Can I trust this observation? | Last ground receipt, age, unknown owner during an outage, blank telemetry interval | Inspect the last report. Avoid duplicate commands while ownership is uncertain. |
| Payload operator | Can the active node finish? | Active owner, available scratch, power headroom and percentage points above the 20% demo trigger | Inspect handoff evidence. Low power on an idle node matters for redundancy but has a different impact. |
| Link operator | Can we return the result before the window closes? | Acknowledged bytes, remaining bytes and time margin. Label any estimate conditional on restoration. | Inspect the ground return route and compare actual progress with remaining opportunity. |
| Customer | Is the result ready to consume? | Verified receipt, elapsed acceptance-to-verification time, digest failure or missing verification | Withhold release on a mismatch. Preserve evidence and investigate before retrying. |
| Shift lead | Is service degrading across runs? | On-time verified delivery rate, unexpected contact failures, stale duration and unresolved incidents | Compare runs and assign follow-up. Requires persistence beyond this demo. |

## Evidence and inference

- [ESA's Cluster operations manager on out-of-limit monitoring](https://blogs.esa.int/rocketscience/2017/09/25/out-of-limits/) explains how parameter limits inform operators. Relay pairs a limit with the selected node, last observation and workload ownership.
- [NASA human-system standard, Volume 2](https://www.nasa.gov/wp-content/uploads/2025/05/nasa-std-3001-vol-2.pdf) addresses stale or missing telemetry cues. This informs the visual design without claiming certification or applicability to this ground console.
- [AWS Ground Station troubleshooting](https://docs.aws.amazon.com/ground-station/latest/ug/troubleshooting-no-data-received.html) describes contacts with no data. [Ground Station metrics](https://docs.aws.amazon.com/ground-station/latest/ug/monitoring.metrics.html) include lock status and bit and block errors. Separate visibility, service state, acknowledged bytes and integrity. Never infer radio quality from geometry or apply RF diagnostics to an optical link without the appropriate source.
- [Kepler Compute](https://kepler.space/compute/) emphasizes rapid insight and reduced downlink demand. [NASA Earthdata terminology](https://www.earthdata.nasa.gov/s3fs-public/2024-02/ESDIS05100_423-SPEC-002_EOSDIS_Terminology_Spec-5.pdf) relates product availability to observation time. Relay has acceptance and verification timestamps only. Acceptance-to-verification excludes capture and preprocessing.
- [Google SRE monitoring guidance](https://sre.google/sre-book/monitoring-distributed-systems/) prioritizes service symptoms and actionable alerts. Keep normal transitions informational. Reserve red for immediate intervention.

## Quantities and limitations

The summary points to one relevant panel. Verification failure outranks connectivity. Missing reports suppress claims about current ownership. The geometry diagram uses predicted distances and vacuum light time, independent of measured network latency.

Time margin = remaining window seconds minus ceiling of remaining bytes divided by the assumed 8 MB/s. At T+00:40, 30 seconds remain and transfer needs 6 seconds, leaving 24 seconds. At T+00:43, 32 MB remain and 27 seconds are left, giving 23 seconds only if service resumes immediately. This optimistic bound omits retries and verification. A positive margin does not guarantee delivery. The threshold of zero is a feasibility boundary. No invented safety buffer is applied.

## Next evidence to collect

1. Obtain planned contact intervals, acquisition grace period and source of link lock. Distinguish expected gaps, missed acquisition and early loss. Do not alarm solely on lack of visibility.
2. Collect acknowledged byte deltas and queue depth. Estimate effective throughput over connected time. Detect a stalled transfer only with outstanding bytes and service expected. Ask operators what delay warrants escalation.
3. Obtain resource limits, thermal derating policy, battery reserve and workload deadlines. Estimate time to a limit and compare with measured checkpoint duration. Never translate the demo's headroom percentage into remaining battery life.
4. Measure verified deliveries by deadline divided by all due runs, including unresolved overdue runs. Track p50/p95 delivery time and longest interruption with denominators and dates. Duplicate receipts count once. A single replay cannot establish reliability.
5. Validate with a payload operator and a customer. Pause at T+00:39, T+00:43 and a corrupt T+00:51. Ask what can be trusted, what action is justified and which evidence changed that decision. Record task time and unsafe release or duplicate retry attempts.

## Attention list implementation

Open **Attention** on Operations to see the current run's findings. They are recalculated from ground observations each tick. Rewind reconstructs earlier findings. This is an advisory display with no acknowledgment database, paging integration or command authority.

- **Critical** covers a mismatched digest or an infeasible return window. Withhold release or preserve the resume point.
- **Warning** covers missing ground reports, a paused transfer, missing verification, no remaining time margin, an unavailable peer during processing or an active owner's power below the trigger.
- **Watch** covers low reserve outside active processing, an earlier deferred handoff that merits continuity review, or predicted threshold crossing. A deferred handoff stays available for review through the end of that run.
- **Info** covers normal transfer, pending checks or a verified receipt. These entries do not increment the count.

The forecast requires five consecutive power samples during processing. It uses the mean change per second over four intervals to estimate the first integer second below 20%. Only crossings within 15 seconds appear. This horizon is a demo choice. The estimate assumes constant decline, does not estimate battery life and is suppressed during ground loss. Replay outages are injected service failures. A geometric visibility gap by itself does not trigger this warning.

The strip keeps a direct shortcut to a critical or warning finding, then routine delivery progress, then a watch. The list always sorts by severity. Select an inspection action to focus its panel and, when applicable, the affected compute node.
