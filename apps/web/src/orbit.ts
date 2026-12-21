import { gstime } from 'satellite.js'
import { BufferGeometry, BufferAttribute, Euler, Vector3 } from 'three'
import { tilt, yaw } from './solar'
import {
  epoch,
  records,
  radius,
  position,
} from '../../../packages/domain/network'
export { epoch }
const orientation = new Euler(tilt, yaw, 0)
export function orbitTime(ms: number) {
  return Math.abs(ms - epoch) > 7 * 86400000 ? epoch : ms
}
export function displayPoint(p: [number, number, number]) {
  return scaled(p).applyEuler(orientation)
}
function scaled(p: [number, number, number]) {
  const v = new Vector3(...p)
  return v.setLength(1.51 * (1 + 4 * (v.length() / radius - 1)))
}

// A track's inertial samples are shared across adjacent ticks. Keep just one
// window per satellite. Only the center point must follow the exact replay time.
const windows = records.map(() => ({
  start: NaN,
  points: [] as Vector3[],
}))
export function tracks(ms: number, current?: [number, number, number][]) {
  const time = orbitTime(ms)
  const { rotation, samples } = inertialTracks(time)
  return samples.map((sample, index) => {
    const points = sample.map((p) =>
      p.clone().applyAxisAngle(axis, -rotation).applyEuler(orientation),
    )
    points[90] = displayPoint(
      current?.[index] ?? position(index, time, rotation),
    )
    return { points, position: points[90] }
  })
}
const axis = new Vector3(0, 1, 0)
export function inertialTracks(ms: number) {
  const time = orbitTime(ms)
  const rotation = gstime(new Date(time))
  const samples = records.map((sat, index) => {
    const step = (2 * Math.PI * 60000) / sat.no / 180
    const start = Math.round(time / step)
    const cache = windows[index]
    if (cache.start !== start) {
      const offset = start - cache.start
      const previous = cache.points
      cache.points = Array.from(
        { length: 181 },
        (_, i) =>
          previous[i + offset] ??
          scaled(position(index, (start + i - 90) * step, 0)),
      )
      cache.start = start
    }
    return cache.points
  })
  return { samples, rotation }
}

// Unit direction of travel at the current sample, in display coordinates.
// Inertial, so tails lie on the drawn orbit rather than the ground track.
export function headings(ms: number) {
  const { samples, rotation } = inertialTracks(ms)
  return samples.map((sample) =>
    sample[91]
      .clone()
      .sub(sample[89])
      .applyAxisAngle(axis, -rotation)
      .applyEuler(orientation)
      .normalize(),
  )
}

// One indexed buffer shared by the visible and occluded passes. The group
// handles sidereal rotation, leaving one independently moving vertex per orbit.
export function trackBuffer(count: number) {
  const geometry = new BufferGeometry()
  const vertices = new BufferAttribute(new Float32Array(count * 181 * 3), 3)
  const distances = new BufferAttribute(new Float32Array(count * 181), 1)
  // Initial bufferData uploads the full array. Discard those dirty spans
  // so the first playback tick only sends its changed vertices.
  vertices.onUpload(() => vertices.clearUpdateRanges())
  distances.onUpload(() => distances.clearUpdateRanges())
  const indices: number[] = []
  for (let j = 0; j < count; j++)
    for (let i = 0; i < 180; i++) {
      const k = j * 181 + i
      indices.push(k, k + 1)
    }
  geometry.setIndex(indices)
  geometry.setAttribute('position', vertices)
  geometry.setAttribute('lineDistance', distances)
  const previous: Vector3[][] = []
  function update(
    samples: Vector3[][],
    current: [number, number, number][],
    rotation: number,
    offset: number,
  ) {
    for (let j = 0; j < count; j++) {
      const sample = samples[j + offset]
      const base = j * 181
      if (previous[j] !== sample) {
        let length = 0
        for (let i = 0; i <= 180; i++) {
          const p = sample[i]
          vertices.setXYZ(base + i, p.x, p.y, p.z)
          if (i) length += p.distanceTo(sample[i - 1])
          distances.setX(base + i, length)
        }
        previous[j] = sample
        vertices.addUpdateRange(base * 3, 181 * 3)
        distances.addUpdateRange(base, 181)
        distances.needsUpdate = true
      }
      const p = scaled(current[j + offset]).applyAxisAngle(axis, rotation)
      vertices.setXYZ(base + 90, p.x, p.y, p.z)
      vertices.addUpdateRange((base + 90) * 3, 3)
    }
    vertices.needsUpdate = true
  }
  return { geometry, update }
}
