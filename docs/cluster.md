# Running the cluster

The console at `/` replays a simulated incident. This page covers the real services behind the **Cluster** page.

```mermaid
flowchart LR
  browser[Browser] -- REST, WebSocket --> gateway
  subgraph Ground
    gateway[Gateway<br>Node, Express] --> pg[(PostgreSQL)]
  end
  subgraph links[Link emulator]
    ga[ODC-A to ground]
    gb[ODC-B to ground]
    peer[ODC-A to ODC-B]
  end
  gateway --- ga --- a[ODC-A<br>Rust, SQLite]
  gateway --- gb --- b[ODC-B<br>Rust, SQLite]
  a --- peer --- b
```

## Three ways to run it

All three serve the console and live controls at <http://localhost:8080/?view=cluster>.

| Command | Needs | What you get |
|---|---|---|
| `npm run cluster` | Node 22, Rust | Plain processes. Starts fastest. Runs are kept in memory, or in PostgreSQL if `DATABASE_URL` is set. |
| `npm run cluster:docker` | Docker | Docker Compose with PostgreSQL and a disk for each node. |
| `npm run cluster:k3d` | Docker, k3d, kubectl | Three Kubernetes nodes: ground, ODC-A and ODC-B. Remove it with `scripts/k3d.sh down`. |

On Windows, `npm run cluster` works with either Rust toolchain. The GNU one (`scoop install rustup-gnu mingw`) does not need Visual Studio. Run the k3d option inside WSL.

Run `npm ci` first. `npm run cluster -- --help` lists the options. To edit the page against a running cluster, use `GATEWAY=http://127.0.0.1:8080 npm run dev`.

There is no authentication. The first two options listen on this machine only, and k3d publishes its port on 127.0.0.1. Do not expose them.

## Simulating real conditions

Every network path crosses the link emulator, a TCP proxy that delays, slows or cuts traffic. Change conditions on the Cluster page, with `--conditions degraded` or `CONDITIONS=degraded` (Compose) at startup, or over HTTP:

```sh
curl -X PUT localhost:8080/lab/conditions -H 'content-type: application/json' \
  -d '{"profile":"orbit","orbitSpeed":60}'
curl -X PUT localhost:8080/lab/conditions -H 'content-type: application/json' \
  -d '{"conditions":{"peer":{"latencyMs":300,"lossPct":5,"kbps":500}}}'
curl -X POST localhost:8080/lab/crash/B
```

| Profile | Effect |
|---|---|
| `clear` | 25 ms one-way delay, 20 Mbit/s |
| `degraded` | 140 ms delay, up to 60 ms jitter, 3% loss, 2 Mbit/s |
| `intermittent` | Ground contact for 8 s, then none for 6 s |
| `ground-outage` | Neither node reaches ground. The nodes still reach each other. |
| `peer-down` | The nodes cannot reach each other |
| `isolated` | All paths down |
| `orbit` | Contact and delay from SGP4 positions of the ten spacecraft, sped up by `orbitSpeed` (1 to 600, 30 by default) |

`a`, `b` and `peer` can each take `up`, `latencyMs`, `jitterMs`, `lossPct` and `kbps`.

What the emulator does not do:

- It sits above TCP. A lost packet appears as one round trip of recovery, plus 200 ms for small writes. Bytes never go missing. Congestion control is not modeled.
- A cut link is silent. Connections hang until they time out, as they would with no signal.
- In the `orbit` profile, geometry sets contact and light delay, plus an assumed 4 ms per hop. Capacity and loss are assumed.
- Battery level is modeled in each node. It falls by 2 points a second under load.

## What the services guarantee

- **Work continues without ground.** Each tile and the event describing it are committed to SQLite in one transaction. Events wait on disk until ground confirms it has stored them.
- **One owner.** ODC-A copies its checkpoint while still working, pauses for the last few tiles, then durably gives up ownership before ODC-B starts at the next epoch. If the message is lost, work pauses until it gets through. Two nodes never own the same run.
- **Nothing counted twice.** Events have stable IDs and ground skips repeats. Uploads continue from the offset ground reports.
- **A receipt means something.** Ground issues it only when the SHA-256 matches and all 120 tiles are accounted for.

One trade-off: if ODC-A fails for good after low power but before the handoff, ODC-B does not take over on its own. It cannot tell a dead peer from a dead link, and guessing wrong would create two owners.

## Tests that break things

```sh
npm run incident                            # cut ground, crash the owner, restore
npm run incident -- --scenario peer-down
npm run incident -- --scenario degraded
```

Each run checks that every tile was committed exactly once and the result was verified. CI also compares the hash with an undisturbed run of the same workload. The recovery and peer-down scenarios run on Kubernetes, where CI deletes the pod that owns the work, and the degraded scenario runs on Compose. The published site replays the recovery run from its own build.

These tests found four faults during development: a node that hung when it restarted, a handoff that never finished on a slow link, a 20 second wait to notice an unreachable peer, and power readings that slowed down when the peer was unreachable.

## Code

| Path | Role |
|---|---|
| [services/odc](../services/odc/src) | Rust node: `work.rs` computes tiles, `store.rs` holds durable state, `main.rs` runs the loops and HTTP API |
| [apps/gateway](../apps/gateway) | Public API, event storage and WebSocket streams. `/metrics` is in Prometheus format. |
| [apps/link](../apps/link) | Link emulator and condition profiles |
| [packages/contracts/cluster.ts](../packages/contracts/cluster.ts) | Shared types, and the function that works out what ground knows |
| [deploy](../deploy) | Kubernetes manifests |
| [scripts/incident.ts](../scripts/incident.ts) | Fault scenarios and checks |

## Differences from the original contract

[contract.md](contract.md) describes the plan. The services differ in these ways:

- Each ODC is its own process with its own disk.
- The result is about 2 MB of real output, sent over HTTP in 64 KB pieces.
- `POST /v1/runs` takes only `scratchGb`. Conditions are set separately.
- `GET /v1/runs/{id}/events` returns the full history over plain HTTP as well.
- The gateway has no rate limit, data expiry or OpenTelemetry tracing. It must run as a single replica.
