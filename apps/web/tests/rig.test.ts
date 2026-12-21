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
