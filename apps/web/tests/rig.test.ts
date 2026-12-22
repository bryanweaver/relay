import { expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { chasePose, createRig, heroPose } from '../src/cameraRig'
import { displayPoint, headings } from '../src/orbit'
import { fov } from '../src/sceneView'
import { motion, replayNetwork } from '../../../packages/domain/network'

const net = replayNetwork(8)
const nodes = net.points.map(displayPoint)
const camera = () => new PerspectiveCamera(fov, 1.8, 0.05, 80)
const screen = (point: Vector3, view: PerspectiveCamera) =>
  point.clone().project(view)

it('frames the ODC and its route from either end', () => {
  for (const path of [net.peer, [...net.peer].reverse()]) {
    const view = camera()
    const [from, next] = path.map((i) => nodes[i])
    createRig().jump(view, chasePose(from, next.clone().sub(from)))
    for (const i of path.slice(0, 3)) {
      const p = screen(nodes[i], view)
      expect(Math.abs(p.x)).toBeLessThan(0.9)
      expect(Math.abs(p.y)).toBeLessThan(0.9)
    }
    // The hop leads away from the viewer.
    expect(view.position.distanceTo(next)).toBeGreaterThan(
      view.position.distanceTo(from),
    )
  }
})
it('keeps Earth in frame and outside the camera for the whole ride', () => {
  const view = camera(),
    rig = createRig()
  const pose = (path: number[]) =>
    chasePose(nodes[path[0]], nodes[path[1]].clone().sub(nodes[path[0]]))
  rig.jump(view, heroPose())
  for (const [to, focus] of [
    [pose(net.peer), true],
    [pose([...net.peer].reverse()), true],
    [heroPose(), false],
  ] as const) {
    const start = performance.now()
    rig.fly(view, to, focus)
    for (let ms = 0; ms <= 2600; ms += 20) {
      rig.step(view, start + ms)
      const distance = view.position.length()
      expect(distance).toBeGreaterThan(1.8)
      const ahead = view.getWorldDirection(new Vector3())
      const toEarth = view.position.clone().negate()
      const limb = Math.asin(1.51 / distance)
      expect(ahead.angleTo(toEarth) - limb).toBeLessThan(
        ((fov / 2) * Math.PI) / 180,
      )
    }
    expect(rig.flying).toBe(false)
    expect(view.position.distanceTo(to.position)).toBeLessThan(1e-9)
  }
})
it('points every tail along real motion', () => {
  const dirs = headings(net.time)
  const later = headings(net.time + 60000)
  dirs.forEach((dir, i) => {
    expect(dir.length()).toBeCloseTo(1, 6)
    expect(Math.abs(dir.dot(nodes[i].clone().normalize()))).toBeLessThan(0.02)
    expect(dir.angleTo(later[i])).toBeLessThan(0.12)
    const moved = displayPoint(replayNetwork(9).points[i]).sub(nodes[i])
    expect(moved.normalize().dot(dir)).toBeGreaterThan(0.95)
  })
  const { speed, altitude, compass } = motion(0, net.time)
  expect(speed).toBeGreaterThan(7.4)
  expect(speed).toBeLessThan(7.7)
  expect(altitude).toBeGreaterThan(500)
  expect(compass).toMatch(/^[NESW]{1,2}$/)
})

it('rides between craft without re-aiming, even when redirected midway', () => {
  const rig = createRig()
  const camera = new PerspectiveCamera(36, 1.6, 0.05, 80)
  const at = (degrees: number) => {
    const a = (degrees * Math.PI) / 180
    return new Vector3(Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0)
  }
  const stops = [at(0), at(36), at(72)]
  rig.jump(camera, heroPose())
  rig.fly(camera, chasePose(stops[0], at(36).sub(at(0))), true, stops[0])
  expect(rig.stationed).toBe(false)
  rig.step(camera, performance.now() + 1e5)
  expect(rig.stationed).toBe(true)
  // Aim and height as seen from the point in orbit below the camera.
  const view = () => {
    const up = camera.position.clone().normalize()
    const look = camera.getWorldDirection(new Vector3())
    return [camera.position.length(), look.dot(up), look.z]
  }
  const before = view()
  const same = () =>
    view().forEach((v, i) => expect(v).toBeCloseTo(before[i], 5))
  rig.ride(camera, stops)
  let last = camera.position.clone()
  for (const ms of [200, 500, 800, 1100]) {
    expect(rig.step(camera, performance.now() + ms)).toBe(true)
    same()
    expect(camera.position.distanceTo(last)).toBeGreaterThan(0.01)
    last = camera.position.clone()
  }
  // Turn back to the first craft while still between two.
  rig.ride(camera, [stops[2], stops[1], stops[0]])
  expect(camera.position.distanceTo(last)).toBeLessThan(1e-6)
  rig.step(camera, performance.now() + 1e5)
  same()
  const home = createRig()
  const other = new PerspectiveCamera(36, 1.6, 0.05, 80)
  home.fly(other, chasePose(stops[0], at(36).sub(at(0))), true, stops[0])
  home.step(other, performance.now() + 1e5)
  expect(camera.position.distanceTo(other.position)).toBeLessThan(1e-5)
})
