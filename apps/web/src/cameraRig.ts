import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { distance, eye } from './sceneView'

export type Pose = { position: Vector3; target: Vector3; up: Vector3 }
const origin = new Vector3(),
  xAxis = new Vector3(1, 0, 0),
  yAxis = new Vector3(0, 1, 0)
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v))
const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

export const heroPose = (length = distance): Pose => ({
  position: new Vector3(...eye).setLength(length),
  target: new Vector3(),
  up: new Vector3(0, 1, 0),
})
// Ride behind and above a spacecraft, looking down its first data hop. The
// craft sits in the near foreground and the route recedes over the horizon.
// A top-down view would flatten the orbit and every hop into one line.
export function chasePose(node: Vector3, toward: Vector3): Pose {
  const up = node.clone().normalize()
  const forward = toward.clone().addScaledVector(up, -toward.dot(up))
  if (forward.lengthSq() < 1e-6) forward.set(up.y, -up.x, 0)
  forward.normalize()
  const side = new Vector3().crossVectors(forward, up)
  return {
    position: node
      .clone()
      .addScaledVector(up, 0.62)
      .addScaledVector(forward, -0.85)
      .addScaledVector(side, 0.44),
    target: node
      .clone()
      .addScaledVector(forward, 0.75)
      .addScaledVector(side, 0.12)
      .addScaledVector(up, -0.4),
    up,
  }
}
const lookAt = ({ position, target, up }: Pose) =>
  new Quaternion().setFromRotationMatrix(
    new Matrix4().lookAt(position, target, up),
  )

// A level frame at a point above Earth: y is away from Earth, -z the heading.
function levelFrame(position: Vector3, rotation: Quaternion) {
  const y = position.clone().normalize()
  const back = new Vector3(0, 0, 1).applyQuaternion(rotation)
  back.addScaledVector(y, -back.dot(y)).normalize()
  const x = new Vector3().crossVectors(y, back)
  return new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, back),
  )
}

// One small rig owns flight, drag, zoom and follow. Every user input can take
// over mid-flight from exactly the pose on screen.
export function createRig() {
  const pose = heroPose()
  let flight: {
    from: Vector3
    start: number
    duration: number
    turn: Quaternion
    base: Quaternion
    local: Quaternion
    radius: number
    lift: number
    bank: {
      frame: Quaternion
      yaw: number
      from: Quaternion
      to: Quaternion
    } | null
    to: Pose
  } | null = null
  // Sliding from craft to craft along the network. The pose turns about Earth's
  // center with the path, so the view never re-aims.
  let ride: {
    from: Pose
    path: Vector3[]
    legs: { turn: Quaternion; angle: number }[]
    total: number
    start: number
    duration: number
  } | null = null
  // The point in orbit that the focused view travels with.
  const anchor = new Vector3()
  let stationed = false
  let focused = false
  let home: Pose | null = null
  const spin = new Quaternion(),
    twist = new Quaternion(),
    offset = new Vector3(),
    right = new Vector3()

  function apply(camera: PerspectiveCamera) {
    camera.position.copy(pose.position)
    camera.up.copy(pose.up)
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()
  }
  function slide(progress: number) {
    const { from, path, legs, total } = ride!
    spin.identity()
    let left = progress * total,
      i = 0
    for (; i < legs.length - 1 && left > legs[i].angle; i++) {
      spin.premultiply(legs[i].turn)
      left -= legs[i].angle
    }
    const part = legs[i].angle ? Math.min(1, left / legs[i].angle) : 1
    spin.premultiply(twist.identity().slerp(legs[i].turn, part))
    const height = path[i].length() * (1 - part) + path[i + 1].length() * part
    const grow = height / path[0].length()
    pose.position.copy(from.position).applyQuaternion(spin).multiplyScalar(grow)
    pose.target.copy(from.target).applyQuaternion(spin).multiplyScalar(grow)
    pose.up.copy(from.up).applyQuaternion(spin)
    anchor.copy(path[0]).applyQuaternion(spin).multiplyScalar(grow)
  }
  function interrupt(camera: PerspectiveCamera) {
    ride = null
    if (!flight) return
    stationed = false
    const depth = camera.position.distanceTo(flight.to.target)
    pose.position.copy(camera.position)
    pose.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    pose.target
      .set(0, 0, -1)
      .applyQuaternion(camera.quaternion)
      .multiplyScalar(depth)
      .add(camera.position)
    flight = null
  }
  return {
    pose,
    get focused() {
      return focused
    },
    get flying() {
      return flight !== null || ride !== null
    },
    get riding() {
      return ride !== null
    },
    /** True once a focus flight has framed its craft. */
    get stationed() {
      return stationed
    },
    /** Slide along craft positions, starting at the one now in view. */
    ride(camera: PerspectiveCamera, stops: Vector3[]) {
      interrupt(camera)
      // Mid-ride, skip the first stop when that would mean turning back to it.
      const [first, next] = stops
      const ahead = !next || anchor.angleTo(next) > first.angleTo(next)
      const path = [anchor.clone(), ...(ahead ? stops : stops.slice(1))]
      const legs = path.slice(1).map((to, i) => ({
        angle: path[i].angleTo(to),
        turn: new Quaternion().setFromUnitVectors(
          path[i].clone().normalize(),
          to.clone().normalize(),
        ),
      }))
      const total = legs.reduce((sum, leg) => sum + leg.angle, 0)
      ride = {
        from: {
          position: pose.position.clone(),
          target: pose.target.clone(),
          up: pose.up.clone(),
        },
        path,
        legs,
        total,
        start: performance.now(),
        duration: 450 + 700 * total,
      }
    },
    jump(camera: PerspectiveCamera, to: Pose) {
      flight = ride = null
      focused = stationed = false
      pose.position.copy(to.position)
      pose.target.copy(to.target)
      pose.up.copy(to.up)
      apply(camera)
    },
    fly(camera: PerspectiveCamera, to: Pose, focus: boolean, craft?: Vector3) {
      interrupt(camera)
      if (focus && !focused)
        home = {
          position: pose.position.clone(),
          target: pose.target.clone(),
          up: pose.up.clone(),
        }
      const riding = focused
      focused = focus
      stationed = false
      if (focus && craft) anchor.copy(craft)
      const from = camera.position.clone()
      const base = camera.quaternion.clone()
      const angle = from.angleTo(to.position)
      // Carry the starting frame around the planet, then blend in the rest of
      // the turn. This keeps Earth in shot and has no pole to flip through.
      const turn = new Quaternion().setFromUnitVectors(
        from.clone().normalize(),
        to.position.clone().normalize(),
      )
      // Between two chase views, turn level with the horizon and dip toward
      // Earth. A direct blend would pitch up through empty sky.
      let bank = null
      if (focus && riding) {
        const end = lookAt(to)
        const frame = levelFrame(from, base)
        const arrival = levelFrame(to.position, end)
        const local = turn.clone().multiply(frame).invert().multiply(arrival)
        bank = {
          frame,
          yaw: 2 * Math.atan2(local.y, local.w),
          from: frame.clone().invert().multiply(base),
          to: arrival.clone().invert().multiply(end),
        }
        if (bank.yaw > Math.PI) bank.yaw -= 2 * Math.PI
        else if (bank.yaw < -Math.PI) bank.yaw += 2 * Math.PI
      }
      const local = turn.clone().multiply(base).invert().multiply(lookAt(to))
      flight = {
        from,
        base,
        turn,
        local,
        bank,
        to,
        start: performance.now(),
        duration: 750 + (bank ? 420 : 260) * angle,
        radius: to.position.length() / from.length(),
        lift: bank ? angle * 0.2 : 0,
      }
    },
    back(camera: PerspectiveCamera) {
      this.fly(camera, home ?? heroPose(), false)
      home = null
    },
    interrupt,
    /** Advance a flight. Returns true while another frame is needed. */
    step(camera: PerspectiveCamera, now: number) {
      if (ride) {
        const t = clamp((now - ride.start) / ride.duration, 0, 1)
        slide(t * t * (3 - 2 * t))
        if (t === 1) ride = null
        apply(camera)
        return ride !== null
      }
      if (!flight) return false
      const t = clamp((now - flight.start) / flight.duration, 0, 1)
      if (t === 1) {
        const { to } = flight
        flight = null
        stationed = focused
        pose.position.copy(to.position)
        pose.target.copy(to.target)
        pose.up.copy(to.up)
        apply(camera)
        return false
      }
      const k = ease(t)
      spin.identity().slerp(flight.turn, k)
      camera.position
        .copy(flight.from)
        .applyQuaternion(spin)
        .multiplyScalar(
          Math.pow(flight.radius, k) *
            (1 + flight.lift * Math.sin(Math.PI * k)),
        )
      const { bank } = flight
      if (bank)
        camera.quaternion
          .copy(spin)
          .multiply(bank.frame)
          .multiply(twist.setFromAxisAngle(yAxis, bank.yaw * k))
          .multiply(twist.copy(bank.from).slerp(bank.to, k))
          .multiply(
            twist.setFromAxisAngle(xAxis, -0.42 * Math.sin(Math.PI * k)),
          )
      else
        camera.quaternion
          .copy(spin)
          .multiply(flight.base)
          .multiply(twist.identity().slerp(flight.local, k))
      camera.updateMatrixWorld()
      return true
    },
    /** Keep station with a moving craft, preserving the user's own angle. */
    follow(camera: PerspectiveCamera, from: Vector3, to: Vector3) {
      if (ride) {
        // The destination moved a little. Land where it is now.
        const { path, legs } = ride
        const i = legs.length - 1
        path[i + 1].copy(to)
        legs[i].turn.setFromUnitVectors(
          offset.copy(path[i]).normalize(),
          right.copy(to).normalize(),
        )
        return
      }
      anchor.copy(to)
      spin.setFromUnitVectors(
        offset.copy(from).normalize(),
        right.copy(to).normalize(),
      )
      const goal = flight ? flight.to : pose
      goal.position.applyQuaternion(spin)
      goal.target.applyQuaternion(spin)
      goal.up.applyQuaternion(spin)
      if (!flight) apply(camera)
    },
    rotate(camera: PerspectiveCamera, dx: number, dy: number) {
      interrupt(camera)
      offset.subVectors(pose.position, pose.target)
      offset.applyQuaternion(spin.setFromAxisAngle(pose.up, -dx))
      right.crossVectors(pose.up, offset).normalize()
      const polar = offset.angleTo(pose.up)
      const next = clamp(polar - dy, 0.12, Math.PI - 0.12)
      offset.applyQuaternion(spin.setFromAxisAngle(right, next - polar))
      pose.position.copy(pose.target).add(offset)
      // Never drag the camera into the atmosphere.
      if (pose.position.length() < 1.8) pose.position.setLength(1.8)
      apply(camera)
    },
    /** Returns false at a limit so the page can scroll instead. */
    zoom(camera: PerspectiveCamera, factor: number) {
      interrupt(camera)
      offset.subVectors(pose.position, pose.target)
      const length = offset.length()
      const next = focused
        ? clamp(length * factor, 0.55, 3)
        : clamp(length * factor, 5, 10)
      if (Math.abs(next - length) < 1e-6) return false
      pose.position.copy(pose.target).add(offset.setLength(next))
      if (pose.position.distanceTo(origin) < 1.8) pose.position.setLength(1.8)
      apply(camera)
      return true
    },
  }
}
