# Verification and independent review

Status unimplemented. Every row is a planned test. Use IDs in test names. Record pass, fail or untested with environment and artifact path. Never infer a pass from a screenshot.

| Test | Method | Expected result |
|---|---|---|
| R1 | Vitest and React Testing Library, repeat on M2 API | Blank, fractional, negative and 5 GB blocked. 4 accepted. Cancel preserves position. Double click creates once. Replay same key and changed key payload exercise idempotency and conflict. |
| R2 | Table-driven domain tests | At 40 capacity 240 MB, margin 192. At 46 capacity 192, margin 160. At 70 zero. Unknown rate is unknown. Test exactly fitting and one byte over. |
| R3 | Playwright at 12,13,20,39,40 | At 39 report age 27 s and 48 tiles. No B ownership leak in DOM, accessible text, scene, event list or inspector. At 40 display 120 and handoff observed 20, received 40. Rewind to 19 clears future details. |
| R4 | Domain and browser | Offsets at 42,45,46,47,50 equal 16,16,16,24,48 MB. At 50 no receipt. At 51 nominal passes and corrupt fails. Compare downloaded digest to independent hash. Replay duplicate offset without increment. |
| R5 | Playwright | Direct URL and sequential replay match for each t 0..55. Verify pause, restart, speed, hidden tab, keyboard, reduced motion, malformed URL, WebGL unavailable and context loss. |
| R6 | Vitest plus browser | Epoch 1 ends at 76, epoch 2 begins at 77. No gaps or duplicates. Inject stale commit, skipped tile and duplicate ID and ensure no false continuity claim. |
| R7 | Peer-down replay | A owns all 120, no epoch change, reason shown at 40, verified delivery at 51. |
| R8 | M2 integration | Disconnect browser with simulated ground healthy. Kill worker at staging and after acknowledgment. Restart, duplicate batch, drop cursor, reconnect and compare projection and receipt with uninterrupted run. No double owner. |
| R9 | Manual and automated | Meet budgets below or record failure with trace. Test Chrome, Firefox and WebKit. Capture desktop, tablet and phone at 8, 39, 40 and 51. |
| R10 | M3 mocked model | Inaccessible future events excluded. Unsupported actions and stale proposals rejected. Rejection causes no mutation. Approval executes once. |

## Release gates

- CI on clean checkout with lockfile, documented runtime versions, formatting, lint, strict typecheck, Vitest, React Testing Library, production build and Playwright. M2 adds Rust format, clippy, tests, database migrations, contract parity, image build and Kubernetes smoke run. Publish reports as CI artifacts. No production secrets.
- Reference profile: record actual CPU, GPU, OS, browser, commit and display refresh. Production build at 1440×900, 60 Hz, DPR capped at 2, cold cache 10 Mbps and 50 ms RTT. Five reloads, median usable controls ≤2 s. Measure from navigation to successful keyboard play. Initial compressed JS ≤250 KiB excluding deferred 3D. Defer textures and cap first scene download at 3 MB. Avoid shared mutable scene state.
- Record 60 seconds of continuous camera interaction under a synthetic 100 event/s feed, p95 frame interval ≤20 ms and p95 input-to-paint ≤100 ms over at least 100 actions. Report measured sample sizes, dropped frames and profiler traces separately from targets. No continuous frames while paused and idle. Bound history to 60 samples per series and 200 visible events. Check ten replays for leaked listeners, textures or timers. Lower pixel ratio before dropping functionality.
- Accessibility target WCAG 2.2 AA. Automated scan plus manual keyboard and screen-reader walkthrough. Visible focus, no traps, text contrast ≥4.5:1 for normal text, status never color-only, action targets ≥44 px, 200% zoom and reduced motion. Announce state changes once, never every tick. Inspect at 360×800, 768×1024, 1024×768 and 1440×900.
- Ask a fresh reviewer to identify last confirmed owner at 39, actual handoff time at 40 and verified bytes at 51 in under 90 seconds. Record misunderstandings. No fabricated usability results.

## Reviewer protocol

Reproduce from a clean install. Check the implementation against the sources, test oracle and UX before reading developer conclusions. Independently recompute tile ranges and digest, inspect network and accessibility output for leaked state, run failure paths and profile the production build. Review the code for lifecycle cleanup, unbounded queues, race conditions, unsupported claims and missing tests. Return findings by severity with requirement, file and line, reproduction, expected versus actual, suggested fix and regression test. Block on incorrect ownership, false verification, unsupported real-world claims, unsafe public writes or broken core journeys. Mark unavailable tests unverified. Retest fixes before accepting.

Portfolio release follows separate approval. Include a public no-login link, 60–90 second recording, architecture diagram, evidence register, CI results, measured budgets and accurate résumé bullet. No claim of operating spacecraft or implementing encrypted live migration.
