import { useEffect, useLayoutEffect, useRef } from 'react'
import { bootEarth, extent, lowMaps } from './boot'
import { tilt, yaw } from './solar'
import { diameter } from './sceneView'

// Adopt the canvas that main.tsx started drawing before React loaded.
export function StartupEarth() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    let active = true
    void bootEarth().then((canvas) => {
      if (!active || !canvas || !ref.current) return
      ref.current.replaceChildren(canvas)
      ref.current.dataset.painted = 'yes'
    })
    return () => {
      active = false
    }
  }, [])
  return (
    <div
      ref={ref}
      className="startup-earth"
      style={{ height: diameter * extent * 100 + '%' }}
      aria-hidden="true"
    />
  )
}

const size = 256
let textures: Promise<Uint8ClampedArray[]> | undefined
function pixels(map: ImageBitmap) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(map, 0, 0, 512, 256)
  return ctx.getImageData(0, 0, 512, 256).data
}
// A CPU-drawn orthographic Earth for the 2D diagram, where WebGL is absent.
function paint(
  ctx: CanvasRenderingContext2D,
  day: Uint8ClampedArray,
  data: Uint8ClampedArray,
  sun: number[],
) {
  const frame = ctx.createImageData(size, size)
  const ct = Math.cos(tilt),
    st = Math.sin(tilt),
    cy = Math.cos(yaw),
    sy = Math.sin(yaw)
  for (let i = 0; i < size * size; i++) {
    const x = (2 * ((i % size) + 0.5)) / size - 1,
      y = 1 - (2 * (Math.floor(i / size) + 0.5)) / size
    const r2 = x * x + y * y
    if (r2 > 1) continue
    const z = Math.sqrt(1 - r2)
    const ny = y * ct + z * st,
      zz = z * ct - y * st
    const nx = x * cy - zz * sy,
      nz = x * sy + zz * cy
    const col = Math.floor(256 - (256 * Math.atan2(nz, nx)) / Math.PI) % 512
    const row = Math.min(255, Math.floor(128 - (256 * Math.asin(ny)) / Math.PI))
    const h = nx * sun[0] + ny * sun[1] + nz * sun[2]
    const light = Math.max(0, Math.min(1, (h + 0.12) / 0.3))
    const idx = 4 * (row * 512 + col)
    const city = Math.max(0, data[idx] - 34) * 1.5 * (1 - light)
    const cloud = (data[idx + 1] / 255) ** 1.4
    const brightness = 0.35 + 0.75 * light
    const tint = [1, 0.72, 0.38]
    for (let j = 0; j < 3; j++)
      frame.data[4 * i + j] =
        (day[idx + j] * (1 - cloud * 0.8) + 215 * cloud) * brightness +
        city * tint[j] +
        (j === 2 ? 14 : 4)
    frame.data[4 * i + 3] = 255
  }
  ctx.putImageData(frame, 0, 0)
}
export function EarthPreview({ sun }: { sun: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let active = true
    textures ??= lowMaps.then((maps) => maps.map(pixels))
    void textures
      .then(([day, data]) => {
        const ctx = active && ref.current?.getContext('2d')
        if (ctx) paint(ctx, day, data, sun)
      })
      .catch(() => {
        textures = undefined
      })
    return () => {
      active = false
    }
  }, [sun])
  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="earth-preview"
      aria-hidden="true"
    />
  )
}
