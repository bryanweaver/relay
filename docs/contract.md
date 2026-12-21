# Relay interface control document v1

All names, thresholds, arithmetic, sequencing and protocol choices are synthetic. This models application-level ownership transfer. It does not implement Axiom's proprietary migration or security technology.

## Reference fixture

Use decimal MB and GB, integer bytes internally. Clock t is integer seconds since 2026-01-01T00:00:00Z, a fictional epoch. Scenarios nominal, peer-down and corrupt. Initial run 042, nodes Sim A and Sim B, gateway Ground. On each tick apply connectivity, ownership changes, tile completion, staging, transfer, verification then publish. Seek rebuilds from seed, never sends commands. Same inputs yield identical observable records. Sample once per second.

| t | Simulator truth | Ground projection |
|---|---|---|
| 0 | Screening v1 accepted and acknowledged on A, epoch 1. Input already onboard, 120 tiles of 20 MB. | Connected, 0/120. |
| 1–12 | Commit four consecutive tiles per second. | At 12 confirm 48/120. |
| 13–17 | All ground routes unavailable through 39. Peer remains up except peer-down fixture. | Ground detects loss at 13. Last report t=12, age t−12. |
| 18 | A power headroom falls below illustrative policy threshold. Request automatic handoff under preconfigured policy. | No new orbital data. |
| 19 | After A commits that tick, B stages through tile 76. In peer-down skip staging and log deferral. | Unchanged except age. |
| 20 | Atomically switch to B epoch 2 before tile 77. In peer-down A stays active under a soft advisory. | Still unknown. |
| 30 | Complete 120 tiles. Buffer 48 MB on owner. | Still unknown. |
| 40 | Restore ground. Replay backlog and snapshot atomically. Contact window [40,70), 8 MB/s useful throughput. | Show historical handoff or deferral, current owner, 240 MB initial budget, 192 MB margin. |
| 41–42 | Acknowledge 8 MB each tick. | At 42 show 16 MB confirmed. |
| 43–45 | Ground interruption. No transfer. | Retain offset. Mark paused. |
| 46 | Reconnect and reconcile offset. | 32 MB remain, 24 s available. |
| 47–50 | Acknowledge 8 MB per tick. | At 50 show received, verification pending. |
| 51 | Compare digest with expected digest. Corrupt fixture flips first received byte. | Verified or integrity failure. Never offer verified receipt on failure. |
| 52–55 | Hold result then stop. | Show summary and replay. |

Power headroom A = max(12, 55−2t) percent, B = 65 percent. Threshold 20 percent. Simulated scratch pool 4000 MB per node, reserve requested GB on owner and on staging destination, release source on commit and remaining reservation at verification. Keep output bytes separate. Peer-down is unavailable from t=13 through 39. Ground sees historical measurements only on recovery. Ground loss never means a worker failed.

Represent each synthetic tile by its ID 1..120. Keep IDs divisible by 50 plus ID 120, each modeled as 16 MB after encoding. Actual demonstration artifact is compact UTF-8 JSON with exact bytes {"tiles":[50,100,120]} and no newline. Hash trusted fixture and independently reconstructed received bytes using SHA-256. Label receipt “Fixture integrity” and distinguish modeled transfer size from artifact byte count. Precompute before enabling replay, handle unavailable crypto with explicit unverified state. Reduction = 1−48/2400 = 98%. Remaining budget = max(0,70−t) × rate assuming uninterrupted service. While offline label conditional estimate. Never divide by zero.

Continuity evidence requires unique IDs 1..120, four commits each second 1..30 and one authorized owner per commit. Reject stale epochs. Staging cannot publish. Ownership compare-and-swap and checkpoint commit share one transaction. A failed staging operation leaves A authoritative. Mark incomplete evidence unknown. Ground clock and last known owner must never be replaced by estimates.

## Software boundaries

Use a TypeScript workspace with apps/web, packages/domain, packages/contracts, apps/gateway, workers/screen and deploy. React reads immutable ground projections via a narrow external store. Keep clock, domain reducer, validated wire types, scene and components separate. Local and HTTP adapters implement createRun, snapshot, subscribe and receipt. Render animation via refs, never advance domain time from frame count. Use discriminated unions, strict TypeScript and runtime validation. Avoid duplicate sources of truth.

M1 replay is local. M2 service runs forward at 1×. Collect an immutable recording for local replay controls. Live view offers “Review recording” and “Return to live”. Disable future seeks on unfinished recordings. Only issue writes from explicit form submission.

| Ground interface | Contract |
|---|---|
| POST /v1/runs | Idempotency-Key UUID. Body workload = screening-v1, scratchGB integer 1..5, scenario enum. 202 returns runId, status accepted and cursor 0. Acceptance precedes edge acknowledgment. Same key and payload returns original response. Changed payload 409. Invalid input 400, insufficient quota 422, throttled 429. |
| GET /v1/runs/{id} | 200 consistent ground snapshot and cursor. Unknown 404. Include status, last observation, link states, nodes, owner knowledge, completed count, acknowledged bytes, verification and visible history. |
| WS /v1/runs/{id}/events?after=N | Stream committed envelopes strictly after cursor, then live. Heartbeat every 5 s. After 15 s silence mark transport stale. Reconnect with jittered 1–30 s backoff. Expired cursor sends reset then client refetches. |
| GET /v1/runs/{id}/receipt | 409 until verified. Return runId, scenario, digestHex, artifactBytes, modeledBytes, tileIds, verifiedAt. |
| GET /healthz and /readyz | Process health and dependency readiness separately. |

Example ground envelope, with illustrative cursor

~~~json
{"v":1,"runId":"042","cursor":87,"eventId":"042-B-20-owner","kind":"owner.changed","source":"B","observedAt":"2026-01-01T00:00:20Z","receivedAt":"2026-01-01T00:00:40Z","payload":{"from":"A","to":"B","epoch":2,"throughTile":76}}
~~~

Kinds and required payloads: run.accepted(requestId), edge.ack(owner,epoch), sample(node,headroomPct,freeMB,peerUp), tiles.committed(first,last,owner,epoch), link.changed(up), migration.requested(reason), migration.deferred(reason), owner.changed(as above), output.ready(modeledBytes), transfer.ack(cumulativeBytes), verification.finished(match,digestHex). Time fields UTC RFC3339. Errors return code, message and requestId. Ground cursor is contiguous per run in receipt order. Deduplicate eventId before allocating cursor. Buffer a gap, recover snapshot, discard stale cursors. Apply backlog as one visible update. Unknown schema versions halt projection with recovery notice.

## M2 persistence and operations

This section is the original plan. [cluster.md](cluster.md) describes what was built and where it differs.

Express owns public validation and WebSocket fanout. Rust simulator owns two logical executors and a persistent local outbox. Internal POST /edge/v1/runs accepts runId and validated spec idempotently. Internal POST /internal/v1/events accepts one ordered batch of up to 256 events and returns durable event IDs after transaction commit. Retry unacknowledged IDs. Simulate link cuts by withholding orbital batches while ground clock continues. Persist tick, owner epoch, tile IDs and outbox atomically in SQLite on a volume. Restart from last committed tick. No unsafe dual writer failover. Separate ground and edge processes, no direct browser access to worker.

PostgreSQL runs(id PK, request_key UNIQUE, request_hash, spec jsonb, status, cursor bigint, projection jsonb), events(run_id FK, cursor bigint, event_id, observed_at timestamptz, received_at timestamptz, kind, payload jsonb, PK(run_id,cursor), UNIQUE(run_id,event_id)), receipts(run_id PK FK, digest, verified_at, artifact_bytes). Lock run row during append, update projection and cursor together. Capture EXPLAIN ANALYZE for ordered cursor replay on 100k fixture rows. Bound replay pages to 256. Purge demo data after 24 h.

Package non-root pinned images. Local ground and edge Kubernetes contexts with explicit service bridge, persistent volumes, resource requests/limits, probes, graceful shutdown and one worker replica. Document setup, migrations, rollback and teardown. Restrict ingress and origin, cap requests at 16 KiB and 5 creates/minute/client. Keep service demo local until auth and isolation exist. Public portfolio uses static M1. Trace request → run → batch with OpenTelemetry. Track backlog, reconnects, handoff outcomes and verification failures without run IDs in metric labels.

Optional M3 assistant reads sanitized visible events only. Output proposal with cited event IDs, cursor, expiry and allowlisted action replay or inspect. Validate references, reject unknown fields and stale cursor, require explicit confirmation and log decision. No shell, credentials or autonomous writes. Test invented citations, hostile event text, timeout and rejection. Core app works without a model.
