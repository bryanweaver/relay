# Relay · orbital workload continuity

**[Open the live demo](https://bryanweaver.github.io/relay/)** · [Watch contact return and the workload recover](https://bryanweaver.github.io/relay/?t=39) (press Play incident)

A browser-based simulation of a compute workload moving between two orbital nodes while ground contact is unavailable. Independent portfolio project with no affiliation to Axiom Space or Kepler. Telemetry, incident timing and transfer sizes are synthetic. Reference orbits use public data.

Behind it is a [real backend](docs/cluster.md): two Rust nodes, a Node gateway and PostgreSQL. Every push starts them on Kubernetes, cuts the ground link, deletes the pod that owns the work and checks that the result is still byte-for-byte correct. **[Watch the latest recorded run](https://bryanweaver.github.io/relay/?view=cluster)**.

![Recorded cluster run: work continues through the ground outage and reports arrive together when contact returns](docs/screenshots/cluster.png)

![Operations dashboard with a live globe, compute, workload, connectivity and event panels](docs/screenshots/operations.png)

| Ride behind a node and look down its data route | Follow a downlink hop by hop |
|---|---|
| ![Chase view behind ODC-A](docs/screenshots/chase-view.png) | ![Downlink moving from ODC-B toward Ground](docs/screenshots/downlink.png) |

## Run locally

Use Node 22.16.0 and npm. Run `npm ci`, then `npm run dev` and open the local URL Vite prints. No credentials or service infrastructure required.

To run the backend and control delay, loss, outages and crashes yourself, use `npm run cluster` (Node and Rust), `npm run cluster:docker` or `npm run cluster:k3d`. See [Running the cluster](docs/cluster.md).

Choose **Play incident**. At T+00:39, check the age of the last report. At T+00:40, compare the ownership change time with its receipt time. At T+00:51, inspect the workload receipt. Repeat with the peer unavailable or the artifact corrupted. The SHA-256 check covers a 22-byte local fixture. No satellite, encrypted process migration or actual 48 MB transfer is involved.

[Mobile capture](docs/screenshots/mobile.png)

## Operations dashboard

Operations fits the desktop viewport from 960 × 540 CSS pixels. For narrow screens and high zoom, the panels stack. Older events scroll inside their panel. Use the expand arrow, double-click a panel heading or press 1–5 for Compute, Orbital network, Connectivity, Workload and Events. Escape restores the overview. The pop-out opens a separate replay at the current instant. Its playback controls are independent.

Use Display settings to mirror the layout, present or enter full screen. Share copies the replay link. Presentation starts playback and follows the latest ground report. Click an ODC on the globe to fly to it and see its latest report. Click a relay to see its motion, what it is carrying, which spacecraft it can see and whether it can see Ground. Relays send no telemetry of their own, so the card shows no power or health. Details opens the telemetry drawer. Escape returns to the same view. ODC-A and ODC-B are simulated identifiers based on [Axiom’s Orbital Data Center terminology](https://www.axiomspace.com/orbital-data-center). Expand Events to filter by title, source, ID or detail. Expand Compute to inspect fleet telemetry. The header help button opens simulation assumptions and sources. Expand Workload for delivery details, the receipt and new runs. Links to the earlier Workloads and Analysis pages open the matching panel.

## Verify

Run `npm run format:check`, `npm run lint`, `npm test` and `npm run build`. Install Chromium with `npx playwright install chromium` then run `npm run test:e2e`. The browser suite serves the production build locally. Run `npm run preview` for a manual walkthrough.

Pushes to `main` run every check, including the Rust, Compose and Kubernetes jobs, then publish to GitHub Pages. `npm run build:pages` builds for the `/relay/` path.

## Code map

- [App](apps/web/src/App.tsx) composes Operations and Cluster. [Replay state](apps/web/src/useReplay.ts) coordinates the adapter, playback clock and [shareable URLs](apps/web/src/navigation.ts).
- [Dashboard](apps/web/src/Dashboard.tsx) manages panel expansion and keyboard shortcuts. [Compute](apps/web/src/Compute.tsx), [Workload](apps/web/src/Workload.tsx) and [Replay](apps/web/src/Replay.tsx) provide shared views.
- [Simulation](packages/domain/replay.ts) controls when ground observers receive evidence. [Network](packages/domain/network.ts) computes geometry separately from the [renderer](apps/web/src/Globe.tsx).

## Engineering notes

The local adapter produces the ground-visible projection of a deterministic recording. React renders that projection. A deferred Three.js scene and SVG fallback share selection state. The [cluster services](docs/cluster.md) are separate from that simulation. M3 agent features remain proposed.

- [Cluster services, conditions and tests](docs/cluster.md)
- [Public evidence and limits](docs/evidence.md)
- [Product requirements](docs/spec.md)
- [Reference fixture and interfaces](docs/contract.md)
- [Verification plan and outstanding release gates](docs/verification.md)
- [Asset credits](apps/web/public/ASSETS.md)

The [early sketch](docs/archive/concept.html) and [original notes](docs/archive/early-concept.md) are historical. Their timing differs from the implemented fixture.

## Globe rendering

- **Earth first.** [boot.ts](apps/web/src/boot.ts) draws Earth with raw WebGL before React loads. It shares [one lighting shader](apps/web/src/earthShader.ts) with the React Three Fiber scene, so the handoff does not change the picture. The 4K maps load after the first interactive frame.
- **Chase view.** Selecting an ODC flies behind it and looks down its first data hop. [cameraRig.ts](apps/web/src/cameraRig.ts) owns flight, drag, zoom and station keeping. From there, choosing another spacecraft slides along the route to it at the same angle and zoom. Dismissing the card returns to the previous view.
- **Direction.** Tails trail each spacecraft along its inertial velocity. Moving dots always mean recorded data: one packet train per acknowledged 8 MB downlink, and one for the checkpoint handoff when Ground learns of it at T+00:40. The route lights up behind the data, and a strip names the node it has reached and those it has passed. The fixture records transfers per second, not per hop, so timing between hops is illustrative. Selecting an ODC only brightens its confirmed route.
- **Idle cost.** The scene renders on demand and draws nothing at rest.

## Globe reference data

Ground represents a fictional gateway at the [NASA JSC survey point](https://www.nasa.gov/wp-content/uploads/2025/09/apollomc-habshaer.pdf). [Solar illumination](https://aa.usno.navy.mil/faq/sun_approx) uses the viewer's device clock independently of replay time.

The 3D view propagates all ten AETHER spacecraft with SGP4 from [CelesTrak GP elements for launch 2026-004](https://celestrak.org/NORAD/elements/gp.php?INTDES=2026-004&FORMAT=JSON), retrieved December 16, 2026. ODC-A and ODC-B use AETHER-3 and AETHER-11 as examples. Their assignment to ARC is unverified. The other eight are simulated relays. Each orbit shows one revolution in axes fixed at the displayed orbit instant. The 2D fallback shows a schematic network.

Replay uses a reference pass starting December 16, 2026 at 11:49 UTC plus T+. The header shows that mission time in UTC, and T+mm:ss counts from the start of the run. Daylight on the globe follows the current time, not the replay. The topology switch shows current geometry only while the bundled data is within seven days of its latest epoch. It does not change replay outcomes. Refresh packages/domain/elements.json in the same order to refresh estimates, preserving the original data for historical playback in a separate fixture before updating.

Altitude is multiplied by four only for display. Routing uses unscaled positions, a spherical 6378.137 km Earth, a simulated 10° minimum ground elevation and a shortest-hop search. Ground cannot relay intersatellite traffic. Replay outages override geometric visibility. The current view estimates the next gateway contact over 24 hours using 30-second samples and one-second refinement. Brief passes may be missed. No terminal pointing, link capacity, weather, atmospheric attenuation or availability guarantees are modeled.

- [Operator decisions and KPI research](docs/operator-priorities.md)
