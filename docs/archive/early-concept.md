# Relay | Orbital compute console

An independent portfolio simulation. Open concept.html and advance through one synthetic image screening run. All times, budgets, node names and results are fictional. No live infrastructure or flight commands.

## Evidence and scope

The supplied Staff Software Engineer posting calls for operator, customer and demo experiences, real-time React/TypeScript and Three.js visualization, ground and edge services, Kubernetes, reviewed agent workflows and traceable verification. These are hiring signals. The posting does not specify screens, protocols for flight hardware, permissions, contact schedules or performance thresholds.

[Axiom's orbital data center overview](https://axiomspace.com/orbital-data-center) describes filtering imagery near its source, retaining data through outages and returning selected results. [Red Hat's collaboration announcement](https://www.redhat.com/en/about/press-releases/red-hat-teams-axiom-space-launch-optimize-axiom-spaces-data-center-unit-1-orbit) gives context for running cloud-native workloads on an edge unit. Neither establishes the design of an internal console.

## Proposed acceptance criteria

| ID | User decision | Verification for the React release |
|---|---|---|
| R1 | Customer selects a cloud screening job and reviews its budget before submission. | Reject a 5 GB request against 4 GB free. Double submission creates one run. |
| R2 | Operator checks whether a result fits the next contact. | With 8 MB/s for 30 s, show 240 MB theoretical capacity, 48 MB result and 192 MB margin. Mark estimates and handle zero throughput. |
| R3 | Operator distinguishes loss of contact from failure. | Freeze the last confirmed progress and age its timestamp. Keep predictions labeled. Confirm from simulator logs that processing continued. |
| R4 | Customer verifies delivery. | Interrupt after 16 MB, resume from that offset, verify digest before marking delivered. Replay duplicate completion events without counting bytes twice. |
| R5 | Reviewer can reproduce the incident without credentials. | Reset and replay identical inputs. Keyboard-only and reduced-motion paths expose the same event history and outcome without WebGL. |

The HTML sketch illustrates R2–R5 with scripted snapshots. It performs no actual transfers, processing or integrity checks. R1 and automated verification are future work.

## Proposed interface and implementation sequence

1. Build a deterministic simulator and typed reducer with Vitest cases keyed to R1–R5. Use React Testing Library for stale status, keyboard navigation and delivery labels. Exercise the entire outage in Playwright in CI.
2. Add a React/TypeScript console. Put the selected workload and its evidence first. Lazy-load a Three.js / React Three Fiber / drei globe showing the node and upcoming contact arc. Selecting a contact changes the budget calculation. Always offer equivalent text. Use simulated geometry until an orbit model is validated.
3. Move the simulator behind Express. POST /runs accepts a request ID, workload version, input reference and resource limits. Return 202 with run ID for ground acceptance. Require a separate edge acknowledgment. GET /runs/:id returns a snapshot and cursor. WebSocket events carry schema version, run ID, sequence, observed and received UTC times, kind and payload. Persist events in PostgreSQL with unique (run_id, sequence). Ignore duplicates, recover gaps via snapshot and replay. Keep simulator truth separate from the ground API.
4. Run a Rust worker on synthetic image tiles with a durable output queue. Package worker and gateway separately. Test two local Kubernetes environments with interrupted connectivity, restarts and limited storage. Trace a run ID through both services. Retain raw inputs until verified delivery under a documented retention policy.
5. Add an optional assistant that drafts a retry with event references. Require human approval and recheck current state before execution. Test stale advice and duplicate approvals.

## Proposed release gates

Record machine, browser, viewport, network profile and commit. On a named reference laptop at 1440×900, target first usable controls within 2 s on cold load at 10 Mbps and 50 ms RTT, p95 interaction latency below 100 ms and p95 frame time below 20 ms during a 60 s orbit drag with 100 events/s. Bound chart history, batch UI updates, isolate frame motion from React state and stop drawing when hidden. Profile before claiming results. Include a mobile and WebGL-disabled run.

Before linking in an application, publish a no-login replay, test its public URL, and attach a short recording, measured performance report and requirement-to-test links. Describe only implemented features.

## Questions for a real team

Who can authorize a retry? Which event proves delivery? How uncertain are contact forecasts? What may be retained during a prolonged outage? Which browser and GPU represent operator hardware?
