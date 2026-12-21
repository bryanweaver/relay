import { expect, it } from 'vitest'
import { solarPosition, houston, direction, tilt, yaw } from '../src/solar'
import { Euler, Vector3 } from 'three'
it('centers Houston and places the equinox sun over Greenwich near UTC noon', () => {
  const location = new Vector3(
    ...direction(houston.lat, houston.lon),
  ).applyEuler(new Euler(tilt, yaw, 0))
  expect(location.z).toBeCloseTo(1, 8)
  const sun = solarPosition(Date.parse('2026-03-20T12:00Z'))
  expect(Math.abs(sun.lat)).toBeLessThan(0.3)
  expect(sun.lon).toBeCloseTo(1.85, 0)
})
it('tracks the solstices and Houston day/night', () => {
  const jsc = new Vector3(...direction(houston.lat, houston.lon))
  const summer = solarPosition(Date.parse('2026-06-21T18:00Z'))
  expect(summer.lat).toBeCloseTo(23.44, 1)
  expect(jsc.dot(new Vector3(...summer.vector))).toBeGreaterThan(0.98)
  const winter = solarPosition(Date.parse('2026-12-21T06:00Z'))
  expect(winter.lat).toBeCloseTo(-23.44, 1)
  expect(jsc.dot(new Vector3(...winter.vector))).toBeLessThan(-0.98)
})

import { epoch, tracks, orbitTime } from '../src/orbit'
it('anchors markers to propagated orbit samples and limits stale extrapolation', () => {
  for (const time of [epoch, epoch + 60000, epoch + 86400000]) {
    const pair = tracks(time)
    expect(pair).toHaveLength(10)
    for (const { points, position } of pair) {
      expect(position).toBe(points[90])
      const altitude = (6378.137 * (position.length() / 1.51 - 1)) / 4
      expect(altitude).toBeGreaterThan(500)
      expect(altitude).toBeLessThan(750)
    }
  }
  expect(orbitTime(epoch + 8 * 86400000)).toBe(epoch)
})

import { network } from '../../../packages/domain/network'
import { displayPoint } from '../src/orbit'
it('reuses inertial samples without drifting on seek and rewind', () => {
  for (const time of [epoch, epoch + 1000, epoch + 53000, epoch + 7000]) {
    const net = network(time)
    const orbits = tracks(time, net.points)
    for (const [i, track] of orbits.entries()) {
      expect(
        track.position.distanceTo(displayPoint(net.points[i])),
      ).toBeLessThan(1e-8)
      expect(track.points[89].distanceTo(track.position)).toBeLessThan(0.13)
      expect(track.points[91].distanceTo(track.position)).toBeLessThan(0.13)
    }
  }
})

import { inertialTracks, trackBuffer } from '../src/orbit'
it('keeps both rendered orbit batches under their markers across seeks', () => {
  const batches = [trackBuffer(2), trackBuffer(8)]
  for (const time of [epoch, epoch + 1000, epoch + 55000, epoch + 2000]) {
    const { samples, rotation } = inertialTracks(time)
    const { points } = network(time)
    for (const [i, batch] of batches.entries()) {
      const offset = i === 0 ? 0 : 2
      batch.update(samples, points, rotation, offset)
      const vertices = batch.geometry.getAttribute('position')
      for (let j = 0; j < vertices.count / 181; j++) {
        const marker = new Vector3()
          .fromBufferAttribute(vertices, j * 181 + 90)
          .applyAxisAngle(new Vector3(0, 1, 0), -rotation)
          .applyEuler(new Euler(tilt, yaw, 0))
        expect(
          marker.distanceTo(displayPoint(points[offset + j])),
        ).toBeLessThan(1e-6)
      }
    }
  }
})
