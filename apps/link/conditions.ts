import {
  linkNames,
  type Conditions,
  type LinkState,
  type Profile,
} from '../../packages/contracts/cluster'
import {
  ground,
  network,
  pass,
  position,
  station,
} from '../../packages/domain/network'

const clear: LinkState = {
  up: true,
  latencyMs: 25,
  jitterMs: 3,
  lossPct: 0,
  kbps: 20_000,
}
const degraded: LinkState = {
  up: true,
  latencyMs: 140,
  jitterMs: 60,
  lossPct: 3,
  kbps: 2_000,
}
const patchy = { ...clear, latencyMs: 60, jitterMs: 20, lossPct: 1 }
const down = { ...clear, up: false }
const all = (link: LinkState): Conditions => ({ a: link, b: link, peer: link })

/** Conditions `elapsed` milliseconds after a profile was selected. */
export function profileAt(
  profile: Profile,
  elapsed: number,
  orbitSpeed = 30,
): Conditions {
  switch (profile) {
    case 'clear':
      return all(clear)
    case 'degraded':
      return all(degraded)
    case 'intermittent': {
      const up = elapsed % 14_000 < 8_000
      return { a: { ...patchy, up }, b: { ...patchy, up }, peer: patchy }
    }
    case 'ground-outage':
      return { a: down, b: down, peer: clear }
    case 'peer-down':
      return { a: clear, b: clear, peer: down }
    case 'isolated':
      return all(down)
    case 'orbit':
      return orbitAt(pass + elapsed * orbitSpeed)
  }
}

const lightKmPerMs = 299_792.458 / 1000
const hopMs = 4
/** Contact and delay from SGP4 positions. Capacity and loss stay assumed. */
export function orbitAt(time: number): Conditions {
  const net = network(time)
  const at = (i: number) => (i === station ? ground : position(i, time))
  const along = (path: number[]): LinkState => {
    if (path.length < 2) return down
    let km = 0
    for (let i = 1; i < path.length; i++) {
      const a = at(path[i - 1])
      const b = at(path[i])
      km += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    }
    const latencyMs = Math.round(km / lightKmPerMs + hopMs * (path.length - 1))
    return { ...clear, latencyMs }
  }
  return { a: along(net.down[0]), b: along(net.down[1]), peer: along(net.peer) }
}

const limits = {
  latencyMs: [0, 2000],
  jitterMs: [0, 1000],
  lossPct: [0, 50],
  kbps: [8, 1_000_000],
} as const
/** Merge a partial change over the current conditions, or return null. */
export function patch(current: Conditions, change: unknown): Conditions | null {
  if (!change || typeof change !== 'object') return null
  const next = structuredClone(current)
  for (const [name, values] of Object.entries(change)) {
    const link = linkNames.find((link) => link === name)
    if (!link || !values || typeof values !== 'object') return null
    for (const [key, value] of Object.entries(values)) {
      if (key === 'up' && typeof value === 'boolean') {
        next[link].up = value
        continue
      }
      if (!Object.hasOwn(limits, key)) return null
      const field = key as keyof typeof limits
      const [min, max] = limits[field]
      if (typeof value !== 'number' || !(value >= min && value <= max))
        return null
      next[link][field] = value
    }
  }
  return next
}
