import { eye, fov, distance as defaultDistance } from './sceneView'
import { displayPoint, headings, inertialTracks, trackBuffer } from './orbit'
import { direction, houston, tilt, yaw } from './solar'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import {
  memo,
  type RefObject,
  type ComponentRef,
  type ComponentProps,
  use,
  useEffect,
  useState,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import {
  SphereGeometry,
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  Euler,
  GreaterDepth,
  type InstancedMesh,
  LessEqualDepth,
  type Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  RepeatWrapping,
  Texture,
  Vector3,
  type WebGLRenderer,
  Line3,
} from 'three'
import { route } from '../../../packages/domain/network'
import { firstHop, layoutLabels } from './labelLayout'
import { earthShader, shell } from './earthShader'
import { loadBitmap, lowMaps, startup, type Maps } from './boot'
import { chasePose, createRig, heroPose } from './cameraRig'
import { Craft, createTrace, pulses, Tails } from './Traffic'
import type { SceneProps } from './Topology'

function textures(maps: Maps) {
  return maps.map((map) => {
    const texture = new Texture(map)
    // Image bitmaps cannot be flipped on upload; the shader flips v instead.
    texture.flipY = false
    texture.wrapS = RepeatWrapping
    texture.anisotropy = 8
    texture.needsUpdate = true
    return texture
  })
}
// Detailed maps wait until the first frame is on screen, so they never compete
// with startup. Each upload gets its own frame to avoid one long stall.
let detail: Promise<Maps> | undefined
const loadDetail = () =>
  (detail ??= Promise.all([
    loadBitmap('earth.webp', 'low'),
    loadBitmap('earth-data.avif', 'low'),
  ]).catch((error) => {
    detail = undefined
    throw error
  }))
const nextFrame = () => new Promise(requestAnimationFrame)
async function uploadDetail(gl: WebGLRenderer, alive: () => boolean) {
  const maps = await loadDetail()
  if (!alive()) return null
  const loaded = textures(maps)
  for (const texture of loaded) {
    await nextFrame()
    if (!alive()) return null
    gl.initTexture(texture)
  }
  return loaded
}

const orientation = new Euler(tilt, yaw, 0)
const ground = new Vector3(...direction(houston.lat, houston.lon))
  .applyEuler(orientation)
  .multiplyScalar(1.515)
const surfaceVertex = /* glsl */ `
varying vec2 at; varying vec3 n; varying vec3 eye;
void main(){
  at = vec2(uv.x, 1. - uv.y);
  n = normal;
  mat3 m = mat3(modelMatrix);
  eye = transpose(m) * cameraPosition / dot(m[0], m[0]) - position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`
const surfaceFragment = /* glsl */ `
varying vec2 at; varying vec3 n; varying vec3 eye;
${earthShader}
void main(){
  gl_FragColor = vec4(encode(surface(at, normalize(n), normalize(eye))) + grain(gl_FragCoord.xy), 1.);
}`
const glowVertex = /* glsl */ `
varying vec3 origin; varying vec3 ray;
void main(){
  mat3 m = mat3(modelMatrix);
  origin = transpose(m) * cameraPosition / dot(m[0], m[0]);
  ray = position - origin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`
const glowFragment = /* glsl */ `
varying vec3 origin; varying vec3 ray;
${earthShader}
void main(){
  gl_FragColor = glow(origin, normalize(ray));
  gl_FragColor.rgb += grain(gl_FragCoord.xy) * gl_FragColor.a;
}`
const sphere = new SphereGeometry(1, 160, 96)
const halo = new SphereGeometry(shell, 64, 40)
const stars = new BufferGeometry()
{
  // Deterministic sky with a faint band, so the camera's motion has parallax.
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const count = 1400
  const points = new Float32Array(count * 3),
    colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2
    const band = i % 3 === 0 ? 0.18 : 1
    const y = (random() * 2 - 1) * band
    const r = Math.sqrt(1 - y * y)
    points.set(
      [
        Math.cos(a) * r * 50,
        (y * 0.8 + Math.cos(a) * r * 0.6) * 50,
        Math.sin(a) * r * 50,
      ],
      i * 3,
    )
    const light = 0.16 + 0.8 * Math.pow(random(), 6)
    const warm = random() * 0.25
    colors.set(
      [light * (0.8 + warm), light * 0.92, light * (1.05 - warm)],
      i * 3,
    )
  }
  stars.setAttribute('position', new BufferAttribute(points, 3))
  stars.setAttribute('color', new BufferAttribute(colors, 3))
}

const starUniforms = {
  scale: { value: Math.min(2, window.devicePixelRatio || 1) },
}
const starVertex = /* glsl */ `
attribute vec3 color; uniform float scale; varying vec3 tint;
void main(){
  tint = color;
  gl_PointSize = (1.1 + 1.5 * color.g) * scale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`
const starFragment = /* glsl */ `
varying vec3 tint;
void main(){
  float r = length(gl_PointCoord - .5) * 2.;
  gl_FragColor = vec4(tint, 1. - smoothstep(.35, 1., r));
}`

const cameraOptions = { position: eye, fov, near: 0.05, far: 80 }
// No powerPreference: asking for the discrete GPU can stall startup on
// dual-GPU laptops, and this scene holds 60 fps on integrated graphics.
const glOptions = { antialias: true, alpha: true }
const resize = { debounce: 0, offsetSize: true }
const dpr: [number, number] = [1, 2]

type Labels = RefObject<HTMLDivElement | null>
// Drei allocates geometry whenever the points array changes. Keep it stable
// until the hop count changes and update its interleaved buffers in place.
type LineHandle = ComponentRef<typeof Line>
function LinkLine({
  points,
  register,
  ...props
}: Omit<ComponentProps<typeof Line>, 'points' | 'ref'> & {
  points: Vector3[]
  register?: Set<LineHandle>
}) {
  const line = useRef<ComponentRef<typeof Line>>(null)
  const [initial] = useState(points)
  useLayoutEffect(() => {
    if (points === initial) return
    const attributes = line.current!.geometry.attributes
    const {
      instanceStart: start,
      instanceEnd: end,
      instanceDistanceStart: from,
      instanceDistanceEnd: to,
    } = attributes
    let length = 0
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i],
        b = points[i + 1]
      start.setXYZ(i, a.x, a.y, a.z)
      end.setXYZ(i, b.x, b.y, b.z)
      from.setX(i, length)
      length += a.distanceTo(b)
      to.setX(i, length)
    }
    start.needsUpdate = true
    from.needsUpdate = true
  }, [points, initial])
  useLayoutEffect(() => {
    const handle = line.current
    if (!register || !handle) return
    register.add(handle)
    return () => {
      register.delete(handle)
    }
  }, [register])
  return <Line ref={line} points={initial} frustumCulled={false} {...props} />
}
const origin = new Vector3()
function World({
  selected,
  target,
  labels,
  ground: connected,
  disconnected,
  peer,
  action,
  sun,
  net,
  down,
  flow,
  flowPath,
  pace,
  hops,
  tracker,
  ready,
}: SceneProps & { labels: Labels }) {
  const { invalidate, gl, scene } = useThree()
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const [low] = useState(() => textures(startup.maps ?? use(lowMaps)))
  const [rig] = useState(createRig)
  const [trace] = useState(createTrace)
  const pulse = useRef<InstancedMesh>(null)
  const [routeLines] = useState(() => new Set<LineHandle>())
  const [litLines] = useState(() => new Set<LineHandle>())
  const highlight = useRef(0)
  const dots = useRef<(Mesh | null)[]>([])
  const drift = useRef({ x: 0, y: 0, held: false })

  const nodes = useMemo(() => [...net.points.map(displayPoint), ground], [net])
  const dirs = useMemo(() => headings(net.time), [net.time])
  const node = nodes[target]
  // Look down the data route. Off the route, face the direction of travel.
  const toward = () => {
    const i = net.peer.indexOf(target)
    const next = net.peer[i + 1] ?? net.peer[i - 1]
    return i < 0 || next === undefined
      ? dirs[target]
      : nodes[next].clone().sub(node)
  }

  useLayoutEffect(() => {
    const layer = labels.current?.parentElement
    const canvas = gl.domElement
    if (!layer) return
    const motion = drift.current
    let pointer: number | null = null,
      x = 0,
      y = 0,
      last = 0
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pointer !== null) return
      pointer = event.pointerId
      canvas.setPointerCapture(pointer)
      x = event.clientX
      y = event.clientY
      motion.held = true
      motion.x = motion.y = 0
      rig.interrupt(camera)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return
      const scale = (2 * Math.PI) / canvas.clientHeight
      // Closer cameras turn more slowly, so the scene tracks the pointer.
      const rate = scale * (rig.focused ? 0.5 : 0.75)
      motion.x = (event.clientX - x) * rate
      motion.y = (event.clientY - y) * rate
      last = event.timeStamp
      x = event.clientX
      y = event.clientY
      rig.rotate(camera, motion.x, motion.y)
      invalidate()
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return
      pointer = null
      motion.held = false
      // Only a flick coasts. A held, stationary release stops dead.
      if (event.timeStamp - last > 40) motion.x = motion.y = 0
      motion.x = Math.max(-0.05, Math.min(0.05, motion.x))
      motion.y = Math.max(-0.05, Math.min(0.05, motion.y))
      invalidate()
    }
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || event.ctrlKey || event.metaKey) return
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? window.innerHeight
            : 1
      const pixels = Math.max(-120, Math.min(120, event.deltaY * unit))
      if (!rig.zoom(camera, Math.exp(pixels * 0.0008))) return
      event.preventDefault()
      invalidate()
    }
    canvas.style.touchAction = 'none'
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    layer.addEventListener('wheel', wheel, { passive: false })
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      layer.removeEventListener('wheel', wheel)
    }
  }, [camera, gl, invalidate, labels, rig])

  const scratch = useMemo(
    () => ({ point: new Vector3(), line: new Line3(), nearest: new Vector3() }),
    [],
  )
  useFrame(({ size: { width, height } }) => {
    if (!labels.current) return
    const now = performance.now()
    if (rig.flying) {
      const riding = rig.riding
      if (rig.step(camera, now)) invalidate()
      // Landed: brighten the confirmed route. Moving dots mean moving data, so
      // selection alone never plays one.
      else if (!riding && rig.focused && peer === true) highlight.current = now
    }
    if (highlight.current) {
      const t = (now - highlight.current) / 900
      const width = t < 1 ? 2 + 2.6 * Math.sin(Math.PI * t) : 2
      for (const line of routeLines) line.material.linewidth = width
      if (t < 1) invalidate()
      else highlight.current = 0
    }
    const motion = drift.current
    if (!motion.held && Math.abs(motion.x) + Math.abs(motion.y) > 0.0006) {
      rig.rotate(camera, motion.x, motion.y)
      motion.x *= 0.92
      motion.y *= 0.92
      invalidate()
    }
    if (pulse.current) {
      trace.step(pulse.current, now, camera.position)
      if (trace.active) invalidate()
      // Reveal the lit route with one uniform instead of new geometry.
      for (const line of litLines) line.material.dashSize = trace.along
      // Mark where the data is and where it has been, on the globe and in the
      // route strip, without a React render per frame.
      const last = flowPath.length - 1
      const mark = (element: Element | undefined, i: number) => {
        const state =
          i < 0 || i > trace.reached
            ? ''
            : i === trace.reached && (trace.active || i === last)
              ? 'here'
              : 'passed'
        const { dataset } = element as HTMLElement
        if (dataset.data !== state) dataset.data = state
      }
      const elements = labels.current.children
      mark(elements[0], flowPath.indexOf(0))
      mark(elements[1], flowPath.indexOf(1))
      mark(elements[2], flowPath.indexOf(nodes.length - 1))
      hops.forEach((id, i) => {
        if (elements[firstHop + i])
          mark(elements[firstHop + i], flowPath.indexOf(id))
      })
      const strip = tracker.current?.children
      if (strip) for (let i = 0; i < strip.length; i++) mark(strip[i], i)
    }
    const project = (point: Vector3) => {
      const view = scratch.point
        .copy(point)
        .applyMatrix4(camera.matrixWorldInverse)
      if (view.z > -camera.near) return { x: -999, y: -999, hidden: true }
      const reach =
        (0.055 * height * camera.projectionMatrix.elements[5]) / (-2 * view.z)
      const projected = view.applyMatrix4(camera.projectionMatrix)
      const x = ((1 + projected.x) * width) / 2
      const y = ((1 - projected.y) * height) / 2
      const nearest = scratch.line
        .set(camera.position, point)
        .closestPointToPoint(origin, true, scratch.nearest)
      return { x, y, reach, hidden: nearest.lengthSq() < 1.51 * 1.51 }
    }
    const points = nodes.slice(0, -1).map(project)
    // The dot keeps a small or eclipsed craft findable; up close it yields to
    // the spacecraft itself.
    points.slice(0, 2).forEach(({ hidden }, i) => {
      const depth = camera.position.distanceTo(nodes[i])
      const near = Math.min(1, Math.max(0, (depth - 1.6) / 1.6))
      const size = (hidden ? 0.0055 : 0.0065 * near) * depth
      dots.current[i]?.scale.setScalar(
        size * ((selected === 'A' ? 0 : 1) === i ? 1.25 : 1),
      )
    })
    const view = rig.focused ? 'focus' : 'orbit'
    if (labels.current.dataset.view !== view) labels.current.dataset.view = view
    layoutLabels(
      labels.current,
      width,
      height,
      points,
      project(ground),
      rig.focused || flow ? hops.map((i) => project(nodes[i])) : [],
      !rig.focused,
    )
  })
  const { samples, rotation } = useMemo(
    () => inertialTracks(net.time),
    [net.time],
  )
  const batches = useMemo(
    () => [trackBuffer(2), trackBuffer(nodes.length - 3)],
    [nodes.length],
  )
  useLayoutEffect(() => {
    batches[0].update(samples, net.points, rotation, 0)
    batches[1].update(samples, net.points, rotation, 2)
    invalidate()
  }, [samples, rotation, net, batches, invalidate])
  useLayoutEffect(
    () => () => {
      for (const batch of batches) batch.geometry.dispose()
    },
    [batches],
  )

  // Start every shader compile before the first draw waits on any of them.
  useLayoutEffect(() => {
    gl.compile(scene, camera)
  }, [gl, scene, camera])

  const handled = useRef<typeof action | null>(null)
  const station = useRef(node)
  const aboard = useRef(target)
  const visit = () => {
    const from = aboard.current
    aboard.current = target
    if (rig.focused && rig.stationed && from !== target) {
      const path = route(net.edges, from, target)
      rig.ride(
        camera,
        (path.length ? path : [from, target]).map((i) => nodes[i]),
      )
    } else rig.fly(camera, chasePose(node, toward()), true, node)
  }
  useLayoutEffect(() => {
    const first = handled.current === null
    const fresh = handled.current !== action
    handled.current = action
    station.current = node
    drift.current.x = drift.current.y = 0
    if (first) rig.jump(camera, heroPose())
    if (!fresh) {
      // Picking another craft anywhere rides the orbit across to it.
      if (rig.focused) visit()
    } else if (action.kind === 'focus') visit()
    else if (first) {
      // Startup and remounts always open on the hero view.
    } else if (action.kind === 'in' || action.kind === 'out')
      rig.zoom(camera, action.kind === 'in' ? 0.9 : 1.1)
    else if (action.kind === 'back') rig.back(camera)
    else
      rig.fly(
        camera,
        action.kind === 'fit'
          ? heroPose(8)
          : {
              position: ground.clone().setLength(defaultDistance),
              target: new Vector3(),
              up: new Vector3(0, 1, 0),
            },
        false,
      )
    invalidate()
    // Replay ticks are handled below without restarting the flight.
  }, [action, target, camera, invalidate, rig])
  useLayoutEffect(() => {
    const previous = station.current
    station.current = node
    if (!rig.focused || previous === node) return
    if (previous.angleTo(node) < 0.2) rig.follow(camera, previous, node)
    else rig.fly(camera, chasePose(node, toward()), true, node)
  }, [node])

  const paths = useMemo(
    () =>
      [peer === false ? [] : net.peer, connected ? down : []].map((path) =>
        path.map((i) => nodes[i]),
      ),
    [net, nodes, down, peer, connected],
  )
  useLayoutEffect(() => {
    if (flow) {
      // During playback, finish within one replay tick at any speed. A single
      // step has no deadline, so take time to show every hop.
      trace.play(
        flowPath.map((i) => nodes[i]),
        pace === null ? 700 * (flowPath.length - 1) : pace * 0.78,
      )
    } else trace.stop()
    invalidate()
    // Geometry changes with the tick that carries the flow.
  }, [flow, flowPath, trace, invalidate])
  const litRoute = useMemo(
    () => flowPath.map((i) => nodes[i]),
    [flowPath, nodes],
  )
  const [uniforms] = useState(() => ({
    day: { value: low[0] },
    data: { value: low[1] },
    sun: { value: new Vector3(...sun) },
  }))
  useLayoutEffect(() => {
    uniforms.sun.value.set(...sun)
    invalidate()
  }, [sun, uniforms, invalidate])
  const [shown, setShown] = useState(false)
  const delivered = useRef(false)
  const painted = () => {
    if (delivered.current) return
    delivered.current = true
    ready()
    setShown(true)
  }
  useEffect(() => {
    if (!shown) return
    let active = true
    let loaded: Texture[] | null = null
    void uploadDetail(gl, () => active).then(
      (maps) => {
        if (!maps) return
        loaded = maps
        uniforms.day.value = maps[0]
        uniforms.data.value = maps[1]
        for (const texture of low) texture.dispose()
        labels.current?.parentElement?.setAttribute('data-detail', '')
        invalidate()
      },
      () => {
        /* Keep the startup maps on network failure. */
      },
    )
    return () => {
      active = false
      loaded?.forEach((texture) => texture.dispose())
    }
  }, [shown, gl, uniforms, low, labels, invalidate])
  return (
    <>
      <points geometry={stars} dispose={null} renderOrder={-2}>
        <shaderMaterial
          vertexShader={starVertex}
          fragmentShader={starFragment}
          uniforms={starUniforms}
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
        />
      </points>
      <mesh
        geometry={sphere}
        dispose={null}
        scale={1.51}
        rotation={orientation}
        onAfterRender={painted}
      >
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={surfaceVertex}
          fragmentShader={surfaceFragment}
        />
      </mesh>
      <mesh
        geometry={halo}
        dispose={null}
        scale={1.51}
        rotation={orientation}
        renderOrder={-1}
      >
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={glowVertex}
          fragmentShader={glowFragment}
          side={BackSide}
          transparent
          premultipliedAlpha
          blending={CustomBlending}
          blendSrc={OneFactor}
          blendDst={OneMinusSrcAlphaFactor}
          depthWrite={false}
        />
      </mesh>
      {[false, true].map((hidden) => (
        <group key={String(hidden)}>
          <group rotation={orientation}>
            <group rotation-y={-rotation}>
              {batches.map(({ geometry }, i) => (
                <lineSegments
                  key={i}
                  geometry={geometry}
                  renderOrder={2}
                  frustumCulled={false}
                >
                  <lineDashedMaterial
                    depthWrite={false}
                    depthFunc={hidden ? GreaterDepth : LessEqualDepth}
                    color="#7da6d1"
                    opacity={
                      i > 0 ? (hidden ? 0.03 : 0.07) : hidden ? 0.22 : 0.42
                    }
                    transparent
                    dashSize={hidden ? 0.035 : 1}
                    gapSize={hidden ? 0.055 : 0}
                  />
                </lineSegments>
              ))}
            </group>
          </group>
          {paths.map(
            (points, i) =>
              points.length > 1 && (
                <LinkLine
                  key={i + '-' + points.length}
                  register={i === 0 ? routeLines : undefined}
                  points={points}
                  depthWrite={false}
                  depthFunc={hidden ? GreaterDepth : LessEqualDepth}
                  renderOrder={2}
                  color={
                    i === 0
                      ? peer
                        ? '#65d8ff'
                        : '#8296b0'
                      : connected
                        ? '#76e3bb'
                        : '#53647c'
                  }
                  opacity={hidden ? 0.4 : i === 0 ? 0.84 : 0.65}
                  transparent
                  lineWidth={2}
                  dashed={hidden || i !== 0 || !peer}
                  dashSize={0.055}
                  gapSize={0.04}
                />
              ),
          )}
        </group>
      ))}
      <Tails heads={nodes} dirs={dirs} />
      <Craft heads={nodes} dirs={dirs} peer={net.peer} />
      {[0, 1].map((i) => (
        <mesh
          key={i}
          ref={(mesh) => {
            dots.current[i] = mesh
          }}
          position={nodes[i]}
          renderOrder={5}
        >
          <sphereGeometry args={[1, 16, 12]} />
          <meshBasicMaterial
            depthTest={false}
            depthWrite={false}
            transparent
            color={
              disconnected[i]
                ? '#ff8990'
                : i === (selected === 'A' ? 0 : 1)
                  ? '#8ce6ff'
                  : '#c3d3e2'
            }
          />
        </mesh>
      ))}
      {flow && flowPath.length > 1 && (
        <LinkLine
          key={'lit' + flowPath.join()}
          points={litRoute}
          register={litLines}
          color={flow.kind === 'downlink' ? '#8dffd0' : '#c4f4ff'}
          lineWidth={4}
          dashed
          dashSize={0}
          gapSize={1000}
          transparent
          opacity={0.9}
          depthTest={false}
          depthWrite={false}
          renderOrder={3}
        />
      )}
      <instancedMesh
        ref={pulse}
        args={[undefined, undefined, pulses]}
        renderOrder={6}
        frustumCulled={false}
        visible={false}
      >
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial
          color={flow?.kind === 'downlink' ? '#b4ffe0' : '#e6fbff'}
          transparent
          depthTest={false}
          depthWrite={false}
        />
      </instancedMesh>
      <mesh position={ground} renderOrder={5}>
        <sphereGeometry args={[0.028, 12, 12]} />
        <meshBasicMaterial
          depthWrite={false}
          transparent
          color={connected ? '#76e3bb' : '#ff8990'}
        />
      </mesh>
    </>
  )
}
export default memo(function Globe(props: SceneProps & { labels: Labels }) {
  return (
    <Canvas
      resize={resize}
      dpr={dpr}
      camera={cameraOptions}
      frameloop="demand"
      gl={glOptions}
      flat
    >
      <World {...props} />
    </Canvas>
  )
})
