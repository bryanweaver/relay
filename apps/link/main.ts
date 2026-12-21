import express from 'express'
import {
  isProfile,
  linkNames,
  type Conditions,
  type LinkChange,
  type LinkReport,
} from '../../packages/contracts/cluster'
import { patch, profileAt } from './conditions'
import { createLink } from './proxy'

const env = process.env
const host = env.HOST ?? '0.0.0.0'
const nodeA = env.NODE_A_URL ?? 'http://127.0.0.1:9101'
const nodeB = env.NODE_B_URL ?? 'http://127.0.0.1:9102'
const gateway = env.GATEWAY_URL ?? 'http://127.0.0.1:8080'

let since = Date.now()
const initial = isProfile(env.PROFILE) ? env.PROFILE : 'clear'
let report: LinkReport = {
  profile: initial,
  orbitSpeed: 30,
  conditions: profileAt(initial, 0),
}
const history: LinkChange[] = [{ at: new Date().toISOString(), ...report }]

const routes = [
  [7201, gateway, 'a'], // ODC-A to ground
  [7202, gateway, 'b'], // ODC-B to ground
  [7203, nodeA, 'a'], // ground to ODC-A
  [7301, nodeB, 'peer'], // ODC-A to ODC-B
  [7302, nodeA, 'peer'], // ODC-B to ODC-A
] as const
const links = routes.map(([port, target, name]) => {
  const link = createLink(target, () => report.conditions[name])
  link.server.listen(port, host)
  return { name, link }
})

function apply(next: LinkReport) {
  const before = report.conditions
  report = next
  for (const name of linkNames) {
    const up = next.conditions[name].up
    if (up === before[name].up) continue
    for (const item of links) if (item.name === name) item.link.changed(up)
    console.log(JSON.stringify({ link: name, up }))
  }
  history.push({ at: new Date().toISOString(), ...next })
  if (history.length > 2000) history.shift()
}
const same = (a: Conditions, b: Conditions) =>
  linkNames.every(
    (n) => a[n].up === b[n].up && a[n].latencyMs === b[n].latencyMs,
  )
setInterval(() => {
  if (report.profile === 'custom') return
  const elapsed = Date.now() - since
  const conditions = profileAt(report.profile, elapsed, report.orbitSpeed)
  if (!same(conditions, report.conditions)) apply({ ...report, conditions })
}, 250)

const app = express()
app.use(express.json({ limit: '16kb' }))
app.get('/healthz', (_, res) => void res.send('ok'))
app.get('/conditions', (_, res) => void res.json(report))
app.get('/history', (_, res) => void res.json(history))
app.put('/conditions', (req, res) => {
  const { profile, orbitSpeed = 30, conditions } = req.body ?? {}
  const speedOk =
    typeof orbitSpeed === 'number' && orbitSpeed >= 1 && orbitSpeed <= 600
  if (isProfile(profile) && speedOk) {
    since = Date.now()
    apply({
      profile,
      orbitSpeed,
      conditions: profileAt(profile, 0, orbitSpeed),
    })
    return void res.json(report)
  }
  const next = profile === undefined && patch(report.conditions, conditions)
  if (!next) return void res.status(400).json({ code: 'invalid_conditions' })
  apply({ ...report, profile: 'custom', conditions: next })
  res.json(report)
})
app.post('/crash/:node', async (req, res) => {
  const url = { A: nodeA, B: nodeB }[req.params.node]
  if (!url) return void res.status(404).json({ code: 'unknown_node' })
  const reply = await fetch(url + '/lab/crash', {
    method: 'POST',
    signal: AbortSignal.timeout(3000),
  }).catch(() => null)
  res.status(reply?.ok ? 202 : 502).json({ crashed: !!reply?.ok })
})
app.listen(Number(env.PORT ?? 7400), host, () =>
  console.log('Link emulator ready'),
)
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => process.exit(0))
