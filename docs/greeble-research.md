# Greeble Systems integration assessment

Reviewed 18 December 2026. The first implementation adapts the SVG power scale and uses custom React markup for route and resource readings. See the instrument credits in apps/web/public/ASSETS.md.

## Source and reuse

[Gallery](https://labs.sntx.co/greeble-systems/) · [Standalone experience](https://labs.sntx.co/greeble-systems/experience.html) · [JavaScript](https://labs.sntx.co/greeble-systems/assets/main.js) · [MIT license](https://labs.sntx.co/greeble-systems/LICENSE.txt)

Taylor Allen's module carries an MIT header. For copied or adapted portions retain the header and ship the full copyright and license text with the distributed app. Keep a source URL, retrieval date and local modification record. Treat the gallery shell, analytics and site imagery as separate from the module.

The inspected JS is 79,875 bytes, 26,731 bytes gzip locally. It registers 31 instrument faces. It binds page elements and shared canvas state, so importing it directly into React would require changes. The standalone export is useful for an isolated design study. A full embedded wall runs its own animation and time model independently of Relay.

## Candidate adaptations

| Source routines | Relay use | Required changes |
|---|---|---|
| relay, network, lamps | Expanded Connectivity route | Draw actual ordered hop IDs from replayNetwork. Separate geometric visibility from confirmed link state. Never animate data flow without evidence. |
| scaleTicks, ladder, gauge | Power headroom | Bind to selected node's last reported percentage, label the 20% threshold and age, preserve the historical plot. |
| telemetry, digits, brackets | Compute and Workload | Drive numeric readout and chart from the same observation. Keep selectable DOM text and units. |
| sequencer | Analysis | Use observed and received timestamps for paired event lanes. Show late reports only after receipt. |

Skip decorative scope noise, radar sweeps, animated spectra and random panel placement in Operations. The simulation has no RF measurements or radar feed. A moving light could incorrectly imply a healthy link during ground loss.

## First experiment

Use the existing expanded Connectivity panel only. Keep the summary untouched. Draw the route with React SVG and CSS using the visual treatment of the source. Bind to the same ground projection and geometry as the replay globe. Keep the direct text route for assistive technology. No new requestAnimationFrame loop.

- At T+08 show confirmed three-hop availability, distinct from actual byte transfer.
- At T+39 show unknown status and last observation age. Any computed path must be marked predicted. Hide the handoff and faults until received.
- At T+40 show the reconciled outcome for each scenario. Peer-down describes a past deferral even if the link is now restored.
- At T+43 retain 16 MB acknowledged and a paused transfer. At T+46 show resumption.
- Verify rewind, reduced motion, keyboard access, panel expansion and the 1280 × 684 layout. Compare production bundle and idle CPU with baseline before expanding scope.
