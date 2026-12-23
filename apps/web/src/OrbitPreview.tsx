import { layoutLabels } from './labelLayout'
import { memo, useLayoutEffect, type RefObject } from 'react'
import { gstime } from 'satellite.js'
import {
  position,
  records,
  radius as earthKm,
  type network,
} from '../../../packages/domain/network'
import { bearing, elevation, distance, fov, radius } from './sceneView'
import { yaw, tilt, direction, houston } from './solar'

// Match the perspective camera without pulling Three into the startup bundle.
// SVG coordinates are relative to a 1000-unit viewport height.
const focal = 500 / Math.tan((fov * Math.PI) / 360)
const angle = yaw
function project([x, y, z]: number[], ground = false) {
  const length = Math.hypot(x, y, z)
  const scale = ground
    ? 1.515
    : (radius * (1 + 4 * (length / earthKm - 1))) / length
  const x1 = x * Math.cos(angle) + z * Math.sin(angle)
  const z1 = z * Math.cos(angle) - x * Math.sin(angle)
  const y2 = y * Math.cos(tilt) - z1 * Math.sin(tilt)
  const z2 = z1 * Math.cos(tilt) + y * Math.sin(tilt)
  const x3 = x1 * Math.cos(bearing) - z2 * Math.sin(bearing)
  const z3 = z2 * Math.cos(bearing) + x1 * Math.sin(bearing)
  const y3 = y2 * Math.cos(elevation) - z3 * Math.sin(elevation)
  const depth = (z3 * Math.cos(elevation) + y2 * Math.sin(elevation)) * scale
  const factor = (focal * scale) / (distance - depth)
  const px = x3 * factor,
    py = -y3 * factor
  const hidden =
    depth < (radius * radius) / distance &&
    Math.hypot(px, py) <
      (focal * radius) / Math.sqrt(distance ** 2 - radius ** 2)
  return { x: px, y: py, hidden }
}
export const OrbitPreview = memo(function OrbitPreview({
  net,
  labels,
  peer,
  connected,
  disconnected,
  down,
}: {
  net: ReturnType<typeof network>
  labels: RefObject<HTMLDivElement | null>
  peer: boolean | null
  connected: boolean
  disconnected: [boolean, boolean]
  down: number[]
}) {
  const nodes = [
    ...net.points.map((p) => project(p)),
    project(direction(houston.lat, houston.lon), true),
  ]
  useLayoutEffect(() => {
    const el = labels.current
    const stage = el?.parentElement
    if (!el || !stage) return
    function place() {
      if (!el || !stage || stage.dataset.phase !== 'loading') return
      const w = stage.clientWidth,
        h = stage.clientHeight
      function px(i: number) {
        const { x, y, hidden } = nodes[i]
        return { x: w / 2 + (x * h) / 1000, y: h / 2 + (y * h) / 1000, hidden }
      }
      layoutLabels(
        el,
        w,
        h,
        records.map((_, i) => px(i)),
        px(nodes.length - 1),
      )
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [labels, nodes])
  const rotation = gstime(new Date(net.time))
  return (
    <svg
      className="startup-orbits"
      aria-hidden="true"
      viewBox="-500 -500 1000 1000"
    >
      {[peer === false ? [] : net.peer, connected ? down : []].map(
        (path, i) =>
          path.length > 1 && (
            <polyline
              key={i}
              points={path.map((j) => nodes[j].x + ',' + nodes[j].y).join(' ')}
              fill="none"
              stroke={i ? '#76e3bb' : peer ? '#65d8ff' : '#53647c'}
              strokeDasharray={i || !peer ? '4 3' : undefined}
              opacity=".78"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          ),
      )}
      <ellipse
        cx={nodes.at(-1)!.x}
        cy={nodes.at(-1)!.y}
        rx="8"
        ry="8"
        fill={connected ? '#76e3bb' : '#ff8990'}
      />
      {records.map((sat, index) => {
        const step = (2 * Math.PI * 60000) / sat.no / 60
        const marker = nodes[index]
        const paths = ['', '']
        const major = index < 2
        // Six fading spans stand in for the shaded comet tail.
        const tail: string[] = []
        let last = ''
        for (let i = -30; i <= 30; i++) {
          const p =
            i === 0
              ? marker
              : project(position(index, net.time + i * step, rotation))
          const point = p.x.toFixed(2) + ' ' + p.y.toFixed(2)
          if (last) paths[Number(p.hidden)] += 'M' + last + 'L' + point
          if (last && i <= 0 && i > -6) tail.unshift('M' + last + 'L' + point)
          last = point
        }
        return (
          <g key={index}>
            {paths.map((path, side) => (
              <path
                key={side}
                d={path}
                fill="none"
                stroke="#719ac5"
                vectorEffect="non-scaling-stroke"
                strokeDasharray={side ? '3 4' : undefined}
                opacity={(major ? 0.42 : 0.07) * (side ? 0.5 : 1)}
              />
            ))}
            {tail.map((d, i) => (
              <path
                key={'tail' + i}
                d={d}
                fill="none"
                stroke={major ? '#7fdfff' : '#a9c7f2'}
                strokeWidth={(major ? 6 : 3.4) * (1 - i / 8)}
                vectorEffect="non-scaling-stroke"
                opacity={
                  Math.pow(1 - i / 6, 1.35) *
                  (major ? 1 : 0.8) *
                  (marker.hidden ? 0.3 : 1)
                }
              />
            ))}
            <circle
              cx={marker.x}
              cy={marker.y}
              r={major ? 9 : 5}
              fill={
                index < 2
                  ? disconnected[index]
                    ? '#ff8990'
                    : '#8ce6ff'
                  : '#8ea2ba'
              }
            />
          </g>
        )
      })}
    </svg>
  )
})
