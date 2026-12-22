import { names } from '../../../packages/domain/network'

function positionLabel(el: Element, x: number, y: number, reason = '') {
  const label = el as HTMLElement
  const transform =
    'translate3d(' +
    x.toFixed(2) +
    'px, ' +
    y.toFixed(2) +
    'px, 0px) translate(-50%, -50%)'
  if (label.style.transform !== transform) label.style.transform = transform
  if (label.dataset.location !== reason) label.dataset.location = reason
}

// Children of the label layer: two ODC labels, Ground, one hit target per
// spacecraft, then the names of the relays on the route.
export const firstHop = 3 + names.length
type Point = {
  x: number
  y: number
  hidden: boolean
  /** Half the spacecraft's width on screen, in pixels. */
  reach?: number
}
export function layoutLabels(
  container: HTMLDivElement,
  width: number,
  height: number,
  craft: Point[],
  ground: Point,
  hops: Point[] = [],
  outward = false,
) {
  const place = ({ x, y: py, hidden }: Point, left: boolean) => {
    const y = py - 23
    const bottom = height - (x < 186 || x > width - 182 ? 72 : 22)
    const reason =
      x < 48 || x > width - 48 || y < 23 || y > bottom
        ? 'Offscreen'
        : hidden
          ? 'Far side'
          : ''
    return reason === 'Offscreen'
      ? { x: left ? 54 : width - 54, y: 30, reason }
      : { x, y, reason }
  }

  const a = place(craft[0], true),
    b = place(craft[1], false)
  const gx = ground.x,
    gy = ground.y + 24
  if (Math.abs(a.x - b.x) < 100 && Math.abs(a.y - b.y) < 52) {
    const move = a.reason ? b : a
    move.y += move.y + 52 <= height - 82 ? 52 : -52
  }
  for (const [label, other] of [
    [a, b],
    [b, a],
  ]) {
    if (Math.abs(label.x - gx) < 75 && Math.abs(label.y - gy) < 36) {
      const xs = [gx - 76, gx + 76, 54, width - 54]
      const candidate = xs
        .filter(
          (x) =>
            x >= 48 &&
            x <= width - 48 &&
            Math.abs(x - gx) >= 75 &&
            (Math.abs(x - other.x) >= 100 || Math.abs(other.y - label.y) >= 52),
        )
        .sort((x, y) => Math.abs(x - label.x) - Math.abs(y - label.x))[0]
      if (candidate !== undefined) label.x = candidate
      else label.y = gy > height / 2 ? gy - 52 : gy + 52
    }
  }

  const elements = container.children
  positionLabel(elements[0], a.x, a.y, a.reason)
  positionLabel(elements[1], b.x, b.y, b.reason)
  positionLabel(elements[2], gx, gy)
  craft.forEach(({ x, y, hidden }, i) =>
    positionLabel(elements[3 + i], x, y, hidden ? 'Far side' : ''),
  )
  hops.forEach((hop, i) => {
    const label = elements[firstHop + i]
    if (!label) return
    // In the orbit view, sit outside the ring, clear of the route lines.
    const dx = hop.x - width / 2,
      dy = hop.y - height / 2
    const push = outward ? 20 / Math.max(1, Math.hypot(dx, dy)) : 0
    const x =
        hop.x + (outward ? dx * push : Math.max(19, (hop.reach ?? 0) + 14)),
      y = hop.y + (outward ? dy * push : -9)
    const outside = x < 10 || x > width - 10 || y < 10 || y > height - 8
    positionLabel(
      label,
      x,
      y,
      outside ? 'Offscreen' : hop.hidden ? 'Far side' : '',
    )
  })
}
