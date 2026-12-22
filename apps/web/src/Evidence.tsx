import { memo } from 'react'
import { Activity, CircleHelp, Link2, Server } from 'lucide-react'

export const Evidence = memo(function Evidence({
  embedded = false,
}: {
  embedded?: boolean
}) {
  const Container = embedded ? 'article' : 'main'
  return (
    <Container className="page narrow">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            <span /> REFERENCE
          </p>
          <h1>Simulation evidence</h1>
          <p className="subtitle">
            Assumptions, architecture and the fixture’s evidence boundaries.
          </p>
        </div>
      </div>
      <section className="panel evidence">
        <h2>
          <CircleHelp size={18} /> Assumptions
        </h2>
        <p>
          Relay is an independent portfolio simulation. The two compute nodes,
          ground gateway, orbital geometry, timing, power, quota and transfer
          rate are synthetic. Relay has no affiliation with Axiom Space or
          Kepler.
        </p>
        <p>
          Ground loses contact at T+00:13 and receives the delayed orbital
          backlog at T+00:40. The resumed transfer uses a cumulative offset. A
          SHA-256 comparison verifies the compact JSON fixture locally. The 48
          MB downlink is modeled.
        </p>
      </section>
      <section className="panel evidence">
        <h2>
          <Activity size={18} /> Architecture
        </h2>
        <p>
          Deterministic local recording → immutable ground projection → React
          console. The customer and operator read the same projection. The globe
          is a deferred demand-rendered layer with an equivalent selectable
          topology.
        </p>
        <p>
          Automated fixture tests cover quota, deterministic seek, stale
          ownership, continuity, offsets, SHA-256 verification and the peer-down
          branch. Release profiling and independent review are tracked
          separately.
        </p>
      </section>
      <section className="panel evidence">
        <h2>
          <Server size={18} /> Cluster test
        </h2>
        <p>
          The Cluster page is separate from the simulation. It shows real
          services: two Rust nodes with their own disks, a Node gateway,
          PostgreSQL and a proxy that delays or cuts their network links. An
          automated test disturbs them and records what happened.
        </p>
        <p>
          The work is an edge filter over generated images, and the result is
          about 2 MB. Power is modeled. The proxy sits above TCP, so packet loss
          appears as retransmission delay. Nothing ran in orbit.
        </p>
      </section>
      <section className="panel evidence">
        <h2>
          <Link2 size={18} /> Public background
        </h2>
        <p>
          Public announcements motivated onboard filtering, delayed contact and
          workload continuity.
        </p>
        <ul>
          <li>
            <a href="https://www.axiomspace.com/orbital-data-center">
              Axiom Space orbital data centers
            </a>
          </li>
          <li>
            <a href="https://www.axiomspace.com/release/axiom-space-kepler-ready-orbital-computing-for-quantum-era">
              Axiom orbital collaboration announcement
            </a>
          </li>
          <li>
            <a href="https://www.solarsystemscope.com/textures/">
              Solar System Scope Earth textures · CC BY 4.0
            </a>
          </li>
        </ul>
      </section>
    </Container>
  )
})
