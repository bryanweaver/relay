import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { LinkState } from '../../../packages/contracts/cluster'
import { pass } from '../../../packages/domain/network'
import { orbitAt, patch, profileAt } from '../conditions'
import { createLink, delayFor } from '../proxy'

const quiet: LinkState = {
  up: true,
  latencyMs: 0,
  jitterMs: 0,
  lossPct: 0,
  kbps: 1_000_000,
}
let state = quiet
let origin: Server
let link: ReturnType<typeof createLink>
let served = 0
const listen = async (server: {
  listen: Server['listen']
  address: Server['address']
}) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
let url = ''
beforeEach(async () => {
  state = quiet
  served = 0
  origin = createServer((req, res) => {
    served++
    const parts: Buffer[] = []
    req.on('data', (part) => parts.push(part))
    req.on('end', () => res.end(Buffer.concat(parts)))
  })
  link = createLink(await listen(origin), () => state)
  url = await listen(link.server as unknown as Server)
})
afterEach(async () => {
  await link.close()
  origin.close()
})
const send = (body: string, timeout = 3000) =>
  fetch(url, {
    method: 'POST',
    body,
    headers: { connection: 'close' },
    signal: AbortSignal.timeout(timeout),
  }).then((reply) => reply.text())

test('delay applies in both directions and bytes stay in order', async () => {
  state = { ...quiet, latencyMs: 60, jitterMs: 30 }
  const body = Array.from({ length: 40_000 }, (_, i) => i % 10).join('')
  const start = performance.now()
  expect(await send(body)).toBe(body)
  expect(performance.now() - start).toBeGreaterThan(115)
})
test('bandwidth sets how long a transfer takes', async () => {
  state = { ...quiet, kbps: 2000 }
  const start = performance.now()
  await send('x'.repeat(50_000)) // 0.2 s each way
  expect(performance.now() - start).toBeGreaterThan(380)
})
test('a dead link is silent, then works again once restored', async () => {
  state = { ...quiet, up: false }
  await expect(send('lost', 200)).rejects.toThrow(/timeout/i)
  expect(served).toBe(0)
  state = quiet
  link.changed(true)
  expect(await send('back')).toBe('back')
})
test('a cut during a request loses the reply', async () => {
  state = { ...quiet, latencyMs: 100 }
  const reply = send('hello', 500)
  setTimeout(() => {
    state = { ...quiet, up: false }
    link.changed(false)
  }, 150)
  await expect(reply).rejects.toThrow(/timeout/i)
  expect(served).toBe(1) // The far side did the work. Only the answer is gone.
})
test('loss adds recovery time instead of removing data', () => {
  const lossy = { ...quiet, latencyMs: 100, lossPct: 10 }
  expect(delayFor(500, lossy, () => 0.5)).toBe(100)
  expect(delayFor(500, lossy, () => 0.05)).toBe(500)
  expect(delayFor(65_536, lossy, () => 0.5)).toBe(300)
})
test('profiles and patches stay within their limits', () => {
  expect(profileAt('ground-outage', 0)).toMatchObject({
    a: { up: false },
    b: { up: false },
    peer: { up: true },
  })
  expect(profileAt('intermittent', 1000).a.up).toBe(true)
  expect(profileAt('intermittent', 9000).a.up).toBe(false)
  const base = profileAt('clear', 0)
  expect(patch(base, { peer: { lossPct: 5 } })?.peer.lossPct).toBe(5)
  for (const bad of [
    null,
    { moon: { up: true } },
    { a: { lossPct: 51 } },
    { a: { latencyMs: '5' } },
    { a: { up: 1 } },
  ])
    expect(patch(base, bad)).toBeNull()
})
test('orbital geometry gives plausible light-time delays', () => {
  const { a, b, peer } = orbitAt(pass)
  for (const path of [a, b, peer].filter((path) => path.up)) {
    expect(path.latencyMs).toBeGreaterThan(5)
    expect(path.latencyMs).toBeLessThan(400)
  }
  expect(a.up || b.up).toBe(true)
})
