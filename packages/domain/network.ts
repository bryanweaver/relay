import { json2satrec, propagate, gstime, eciToEcf } from 'satellite.js'
import { houston, direction } from './solar'
import data from './elements.json'
export const records = data.map((row) =>
  json2satrec(row as Parameters<typeof json2satrec>[0]),
)
export const epoch = Math.max(...data.map((row) => Date.parse(row.EPOCH + 'Z')))
export const pass = Date.UTC(2026, 11, 16, 11, 49)
export const radius = 6378.137
export const names = data.map((row) => row.OBJECT_NAME)
export const station = records.length
type Point = [number, number, number]
export const ground = direction(houston.lat, houston.lon).map(
  (v) => v * radius,
) as Point
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const delta = (a: Point, b: Point): Point => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
]
export function visible(a: Point, b: Point) {
  const d = delta(b, a)
  const t = Math.max(0, Math.min(1, -dot(a, d) / dot(d, d)))
  return Math.hypot(a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2]) > radius
}
export function position(
  i: number,
  time: number,
  rotation = gstime(new Date(time)),
): Point {
  const state = propagate(records[i], new Date(time))
  if (!state) throw Error('Invalid orbit')
  const { x, y, z } = eciToEcf(state.position, rotation)
  return [x, z, -y]
}
const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
/** Speed, altitude and ground-track heading (degrees clockwise from north). */
export function motion(i: number, time: number) {
  const state = propagate(records[i], new Date(time))
  if (!state) throw Error('Invalid orbit')
  const { x, y, z } = state.velocity
  const a = position(i, time),
    b = position(i, time + 1000)
  const r = Math.hypot(...a)
  const d = delta(b, a)
  // Local east is the y axis crossed with the position. North completes it.
  const flat = Math.hypot(a[0], a[2])
  const east = (d[0] * a[2] - d[2] * a[0]) / flat
  const north =
    (d[1] * flat * flat - a[1] * (d[0] * a[0] + d[2] * a[2])) / (flat * r)
  const heading = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
  return {
    speed: Math.hypot(x, y, z),
    altitude: r - radius,
    heading,
    compass: compass[Math.round(heading / 45) % 8],
  }
}
export function aboveMask(a: Point) {
  const d = delta(a, ground)
  return dot(d, ground) > Math.sin(Math.PI / 18) * radius * Math.hypot(...d)
}
export function route(edges: number[][], from: number, to: number) {
  const queue = [[from]],
    seen = new Set([from])
  for (const path of queue) {
    const last = path[path.length - 1]
    if (last === to) return path
    for (const next of edges[last])
      if (!seen.has(next)) {
        seen.add(next)
        queue.push([...path, next])
      }
  }
  return []
}
export function network(time: number) {
  const points = records.map((_, i) => position(i, time))
  const edges = points.map((a) =>
    points.flatMap((b, j) => (a !== b && visible(a, b) ? [j] : [])),
  )
  const peer = route(edges, 0, 1)
  const contacts = points.flatMap((p, i) => (aboveMask(p) ? [i] : []))
  // Ground is an endpoint only. Never route intersatellite traffic through it.
  const down = contacts.length
    ? [0, 1].map((i) => route([...edges, contacts], station, i))
    : [[], []]
  return { time, points, edges, contacts, peer, down }
}
const replay = new Map<number, ReturnType<typeof network>>()
export function replayNetwork(t: number) {
  if (!replay.has(t)) replay.set(t, network(pass + t * 1000))
  return replay.get(t)!
}
export function acquisition(time: number) {
  for (let dt = 30; dt <= 86400; dt += 30) {
    if (records.some((_, i) => aboveMask(position(i, time + dt * 1000)))) {
      let lo = dt - 30,
        hi = dt
      while (hi - lo > 1) {
        const mid = Math.floor((hi + lo) / 2)
        if (records.some((_, i) => aboveMask(position(i, time + mid * 1000))))
          hi = mid
        else lo = mid
      }
      return time + hi * 1000
    }
  }
  return null
}
