// Spacecraft, their direction of travel, and the data route between them.
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CustomBlending,
  DoubleSide,
  GreaterDepth,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type InstancedMesh,
  LessEqualDepth,
  Matrix4,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Quaternion,
  Vector3,
} from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const steps = 28
// A comet tail behind every craft makes direction readable in a still frame.
// Two vectors per craft describe it; the vertex shader bends it along the orbit.
function tailGeometry(count: number) {
  const geometry = new InstancedBufferGeometry()
  const strip = new Float32Array((steps + 1) * 2 * 3)
  const index: number[] = []
  for (let i = 0; i <= steps; i++) {
    strip.set([i / steps, -1, 0, i / steps, 1, 0], i * 6)
    if (i < steps) {
      const k = i * 2
      index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
  }
  geometry.setAttribute('position', new BufferAttribute(strip, 3))
  geometry.setIndex(index)
  const head = new InstancedBufferAttribute(new Float32Array(count * 3), 3)
  const dir = new InstancedBufferAttribute(new Float32Array(count * 3), 3)
  geometry.setAttribute('head', head)
  geometry.setAttribute('dir', dir)
  geometry.instanceCount = count
  return { geometry, head, dir }
}
const tailVertex = /* glsl */ `
attribute vec3 head, dir;
varying float age, across, major;
void main() {
  age = position.x; across = position.y;
  major = gl_InstanceID < 2 ? 1. : 0.;
  float r = length(head);
  float a = age * mix(.44, .6, major);
  vec3 u = head / r;
  vec3 p = (u * cos(a) - dir * sin(a)) * r;
  vec3 tangent = u * sin(a) + dir * cos(a);
  vec3 toCamera = cameraPosition - p;
  // Near constant width on screen, without swelling as the camera rides close.
  float width = mix(.0046, .0082, major) * mix(1., .5, smoothstep(3., 1., length(toCamera))) * length(toCamera);
  vec3 wide = normalize(cross(tangent, toCamera));
  gl_Position = projectionMatrix * viewMatrix * vec4(p + wide * across * width * (1. - .8 * age), 1.);
}`
const tailFragment = /* glsl */ `
uniform float strength;
varying float age, across, major;
void main() {
  float alpha = pow(1. - age, 1.35) * (1. - across * across * .8) * mix(.8, 1., major) * strength;
  vec3 c = mix(mix(vec3(.66, .78, .95), vec3(.36, .85, 1.), major), vec3(1.), .55 * pow(1. - age, 6.));
  gl_FragColor = vec4(c * alpha, alpha * .75);
}`
const visible = { strength: { value: 1 } }
const occluded = { strength: { value: 0.3 } }

export function Tails({ heads, dirs }: { heads: Vector3[]; dirs: Vector3[] }) {
  const tails = useMemo(() => tailGeometry(dirs.length), [dirs.length])
  useLayoutEffect(() => () => tails.geometry.dispose(), [tails])
  useLayoutEffect(() => {
    dirs.forEach((dir, i) => {
      dir.toArray(tails.dir.array, i * 3)
      heads[i].toArray(tails.head.array, i * 3)
    })
    tails.head.needsUpdate = tails.dir.needsUpdate = true
  }, [heads, dirs, tails])
  return [visible, occluded].map((uniforms, i) => (
    <mesh
      key={i}
      geometry={tails.geometry}
      frustumCulled={false}
      renderOrder={3}
    >
      <shaderMaterial
        vertexShader={tailVertex}
        fragmentShader={tailFragment}
        uniforms={uniforms}
        side={DoubleSide}
        depthWrite={false}
        depthFunc={i ? GreaterDepth : LessEqualDepth}
        transparent
        premultipliedAlpha
        blending={CustomBlending}
        blendSrc={OneFactor}
        blendDst={OneMinusSrcAlphaFactor}
      />
    </mesh>
  ))
}

// Baked face shading: the craft share one unlit program with the other markers.
function painted(geometry: BufferGeometry, color: string) {
  const base = new Color(color),
    normal = geometry.getAttribute('normal')
  const colors = new Float32Array(normal.count * 3)
  for (let i = 0; i < normal.count; i++) {
    const light =
      0.62 +
      0.38 * normal.getY(i) +
      0.16 * normal.getX(i) -
      0.12 * normal.getZ(i)
    base
      .clone()
      .multiplyScalar(Math.max(0.25, light))
      .toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  return geometry.index ? geometry.toNonIndexed() : geometry
}
// Local axes: +Z along the velocity, +Y away from Earth. Illustrative craft.
const craft = mergeGeometries([
  painted(new BoxGeometry(0.036, 0.034, 0.07), '#e8eef2'),
  painted(new BoxGeometry(0.0375, 0.012, 0.04), '#e2a23f'),
  ...[-1, 1].flatMap((side) => [
    painted(
      new BoxGeometry(0.02, 0.004, 0.004).translate(side * 0.026, 0, 0),
      '#aebdca',
    ),
    ...[0, 1, 2].map((i) =>
      painted(
        new BoxGeometry(0.026, 0.002, 0.044).translate(
          side * (0.05 + i * 0.0285),
          0,
          0,
        ),
        i === 1 ? '#2c5f9e' : '#27548f',
      ),
    ),
  ]),
  painted(
    new ConeGeometry(0.014, 0.014, 14, 1, true).translate(0, -0.025, 0.012),
    '#ffffff',
  ),
  painted(
    new ConeGeometry(0.009, 0.022, 10)
      .rotateX(Math.PI / 2)
      .translate(0, 0, 0.045),
    '#65d8ff',
  ),
])
// A smaller bus with a single wing pair and an optical terminal fore and aft.
const relayCraft = mergeGeometries([
  painted(new BoxGeometry(0.026, 0.024, 0.04), '#dbe3ea'),
  painted(new BoxGeometry(0.027, 0.008, 0.024), '#8fa3b5'),
  ...[-1, 1].flatMap((side) => [
    painted(
      new BoxGeometry(0.036, 0.002, 0.026).translate(side * 0.036, 0, 0),
      '#2c5f9e',
    ),
    painted(
      new ConeGeometry(0.008, 0.014, 12)
        .rotateX((side * Math.PI) / 2)
        .translate(0, 0.004, side * 0.027),
      '#76e3bb',
    ),
  ]),
])
const dart = new ConeGeometry(0.03, 0.105, 5)
const basis = new Matrix4(),
  x = new Vector3(),
  y = new Vector3(),
  z = new Vector3(),
  yAxis = new Vector3(0, 1, 0),
  turn = new Quaternion(),
  scale = new Vector3()

export function Craft({
  heads,
  dirs,
  peer,
}: {
  heads: Vector3[]
  dirs: Vector3[]
  peer: number[]
}) {
  const odc = useRef<InstancedMesh>(null)
  const relays = useRef<InstancedMesh>(null)
  const models = useRef<InstancedMesh>(null)
  const sizes = useRef<number[]>([])
  const count = dirs.length - 2
  useLayoutEffect(() => {
    for (let i = 0; i < 2; i++) {
      y.copy(heads[i]).normalize()
      x.crossVectors(y, dirs[i]).normalize()
      z.crossVectors(x, y)
      odc.current!.setMatrixAt(
        i,
        basis.makeBasis(x, y, z).setPosition(heads[i]),
      )
    }
    odc.current!.instanceMatrix.needsUpdate = true
    for (let i = 0; i < count; i++) {
      const head = heads[i + 2]
      y.copy(head).normalize()
      x.crossVectors(y, dirs[i + 2]).normalize()
      z.crossVectors(x, y)
      models.current!.setMatrixAt(i, basis.makeBasis(x, y, z).setPosition(head))
    }
    models.current!.instanceMatrix.needsUpdate = true
    sizes.current = []
  }, [heads, dirs, count])
  // The arrow marks a distant relay. Up close it yields to the spacecraft.
  useFrame(({ camera }) => {
    let changed = false
    for (let i = 0; i < count; i++) {
      const head = heads[i + 2]
      const depth = camera.position.distanceTo(head)
      const size = Math.min(1, Math.max(0, (depth - 1.6) / 1.6))
      if (sizes.current[i] === size) continue
      sizes.current[i] = size
      changed = true
      relays.current!.setMatrixAt(
        i,
        basis.compose(
          head,
          turn.setFromUnitVectors(yAxis, dirs[i + 2]),
          scale.setScalar(size),
        ),
      )
    }
    if (changed) relays.current!.instanceMatrix.needsUpdate = true
  })
  const route = peer.join()
  useLayoutEffect(() => {
    const on = new Color('#a5efff'),
      off = new Color('#8ea2ba')
    const ids = route.split(',').map(Number)
    for (let i = 0; i < count; i++)
      relays.current!.setColorAt(i, ids.includes(i + 2) ? on : off)
    relays.current!.instanceColor!.needsUpdate = true
  }, [route, count])
  return (
    <>
      <instancedMesh
        ref={odc}
        args={[craft, undefined, 2]}
        frustumCulled={false}
        dispose={null}
      >
        <meshBasicMaterial vertexColors side={DoubleSide} />
      </instancedMesh>
      <instancedMesh
        ref={models}
        args={[relayCraft, undefined, count]}
        frustumCulled={false}
        dispose={null}
      >
        <meshBasicMaterial vertexColors side={DoubleSide} />
      </instancedMesh>
      <instancedMesh
        ref={relays}
        args={[dart, undefined, count]}
        renderOrder={4}
        frustumCulled={false}
        dispose={null}
      >
        <meshBasicMaterial transparent depthTest={false} depthWrite={false} />
      </instancedMesh>
    </>
  )
}

const train = 9
// Room for the packet train and a marker on every node it has reached.
export const pulses = train + 14
const point = new Vector3()
/** Follows one recorded transfer along its route. While it moves it needs
 * frames. Once delivered it holds the lit route and costs nothing. */
export function createTrace() {
  let path: Vector3[] = [],
    lengths: number[] = [],
    total = 0,
    start = 0,
    duration = 1,
    active = false
  // Position after a distance along the path, written into `point`.
  function locate(along: number) {
    let leg = 0
    while (leg < lengths.length - 1 && along > lengths[leg])
      along -= lengths[leg++]
    point.lerpVectors(
      path[leg],
      path[leg + 1],
      Math.min(1, along / lengths[leg]),
    )
    return leg
  }
  return {
    /** Index of the last node the data has reached, or -1 with no transfer. */
    reached: -1,
    /** Distance covered so far, for revealing the lit route. */
    along: 0,
    get active() {
      return active
    },
    play(points: Vector3[], ms: number) {
      duration = ms
      path = points
      lengths = points.slice(1).map((p, i) => p.distanceTo(points[i]))
      total = lengths.reduce((a, b) => a + b, 0)
      start = performance.now()
      active = total > 0
      this.reached = active ? 0 : -1
      this.along = 0
    },
    stop() {
      active = false
      path = []
      this.reached = -1
      this.along = 0
    },
    step(mesh: InstancedMesh, now: number, camera: Vector3) {
      mesh.visible = path.length > 1
      if (!mesh.visible) return
      const t = Math.min(1.25, (now - start) / duration)
      if (t === 1.25) active = false
      const head = Math.min(1, t)
      this.along = head * total
      this.reached = head === 1 ? path.length - 1 : locate(this.along)
      for (let i = 0; i < train; i++) {
        const at = t - i * 0.022
        locate(Math.min(1, Math.max(0, at)) * total)
        const size =
          at >= 1 || at < 0
            ? 0
            : 0.0085 * (1 - i / train) * point.distanceTo(camera)
        mesh.setMatrixAt(
          i,
          basis.makeScale(size, size, size).setPosition(point),
        )
      }
      for (let i = train; i < pulses; i++) {
        const node = path[i - train]
        const size =
          node && i - train <= this.reached
            ? 0.0062 * node.distanceTo(camera)
            : 0
        mesh.setMatrixAt(
          i,
          basis.makeScale(size, size, size).setPosition(node ?? point),
        )
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
