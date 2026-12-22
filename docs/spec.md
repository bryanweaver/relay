# Relay 1.0 · implementation specification

Status proposed for development. Read evidence.md, contract.md and verification.md alongside this file. These supersede the early sketch. No affiliation, live data, orbit prediction, actual satellite control, encryption or cloud billing. Everything numerical below is a reproducible demo choice. The product must make that obvious.

## Product decision

In under 90 seconds a hiring reviewer should be able to explain where a workload ran, what ground could know during an outage, whether processing continued and what reached the customer. An operator needs trustworthy freshness and ownership. A customer needs a useful result and receipt. Give both views of the same run. Optimize first for a laptop screen share, then mobile and keyboard. No sign-in, onboarding wall or autoplay camera flyover.

## Routes and interaction

- / opens a populated, paused operations view at T+00:08. Primary action “Play incident”. Show the prompt “Can processing continue without ground contact?” and a visible Simulation badge. /runs/042 opens the same fixture with Workload expanded. /evidence explains assumptions, sources, test status and architecture. Preserve the session across navigation. Back restores selection. Invalid run IDs show a recovery link.
- Share via URL with scenario, integer t, view and node only. Validate against allowlists, clamp time, default invalid values. Open shared links paused. No private data or external analytics. Reload reconstructs the same snapshot. Use replaceState while scrubbing.
- Primary navigation contains Operations and Cluster. The header help button pauses playback and opens the reference material. Preserve /evidence for direct links and open legacy ?view=fleet, workload and analysis links in the matching expanded panel. Operations fits five panels and playback without document scrolling from 960 × 540 CSS pixels. At narrower widths or shorter heights stack panels and allow vertical scrolling. Keep the simulation badge visible and reserve scene space during loading.
- Compute shows each node’s role, scratch capacity and power. Select a node by keyboard, button or globe marker. Expand Compute for the node inspector and telemetry. Focus node opens the orbital panel. Select a relay for its motion, route state and sight lines, without power or health because none is modeled. Expanded Events filters the received event history at the selected replay time. Display settings groups mirrored layout, presentation and full screen.
- Scene uses React Three Fiber mounted after a WebGL boot frame, a custom camera rig, textured Earth, subtle atmosphere, two labeled markers and distinguishable ground and peer paths. Synthetic geometry labeled “Illustrative orbit”. Use an unlocated ground gateway symbol. Do not imply exact locations. Hide occluded labels or provide edge indicators. Orbit drag, limited zoom, Reset view and Fit pair. No scroll hijacking. No hidden-object leakage during outages. Provide SVG topology with identical selection and text if WebGL fails or context is lost. Source and license every asset locally.
- Visual language: near-black navy #07111D, surfaces #101E2D, text #ECF3FB, secondary #ABC0D2, cyan selection #65D8FF, mint confirmed #76E3BB, amber stale #FFD083. Validate contrast. Use system sans and tabular mono digits, 14 px body, 12 px minimum metadata, 8 px spacing rhythm. Avoid decorative gauges, excessive glow and tiny floating text. Icons always have accessible labels.
- Timeline offers play/pause, ±1 second via keyboard range, 1×/4×, previous/next observed event, restart at zero and scenario picker. Pause on scrub or hidden tab. At end show Replay. Mark late arrivals separately from occurrence. Event rows reveal source, ID, observed and received times plus plain-language consequence. No future events in navigation before receipt except explicitly labeled scenario controls.
- One mission clock shows replay UTC. T+mm:ss is time since the run started.
- Expanded Workload shows workload version, selected input, requested quota, processed tiles, returned bytes, deadline estimate, receipt and timeline. New run opens a labeled form with preset screening v1 and 1–5 GB integer scratch request, default 3. Show available 4 GB. Block invalid submissions inline. Confirm starts a fresh isolated replay at zero. Preserve existing run on cancel. No arbitrary code uploads.
- Evidence drawer after reconciliation offers Ground / Simulator truth comparison with time-aligned events and missing tile IDs. Truth becomes available only after reconciliation, resets on rewind before it. Provide a downloadable synthetic JSON receipt only after verification.

## Required scenarios and traceability

| ID | Origin | Behavior and acceptance |
|---|---|---|
| R1 | J,G | Validate quota at both boundaries. 4 GB succeeds, 5 fails. Repeated submission returns one run. |
| R2 | A,E | Estimate contact feasibility using remaining bytes and available seconds. Display assumptions and unknown rate separately from zero. |
| R3 | A,F | On loss freeze values, age last sample and show “Current owner unknown”. No hidden migration indication until replay arrives. |
| R4 | A | Resume from acknowledged offset. Delivery requires checked artifact digest. Duplicate receipts never increase totals. |
| R5 | J | Deterministic seek, reload, replay, keyboard and graphics fallback produce equivalent results. |
| R6 | E,F | One logical run changes owner during outage. Reconciled evidence shows one commit per tile with no simulated processing gap. |
| R7 | F | If peer unavailable, retain source ownership and show deferred migration after reconnect. No invented success. |
| R8 | J | Distinguish browser transport loss from simulated ground loss. Recover via cursor and snapshot without state regression. |
| R9 | J | Responsive accessible controls, measured performance and release evidence per verification.md. |
| R10 | J | Optional agent proposal requires review, expires on state change and cannot execute arbitrary actions. |

## Scope and order

M1 deliver R1–R7 and R9 as a static no-login React app with local deterministic adapter and real fixture hashing. M2 deliver service adapter, persistence, Rust worker, deployment and R8 with parity tests. M3 optional R10 after core acceptance. No authentication, billing, real telemetry, actual process memory migration or multi-tenant admin in this demo. Never show placeholder controls for deferred capabilities.
