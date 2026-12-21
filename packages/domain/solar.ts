const rad = Math.PI / 180
// NASA Apollo Mission Control survey point. The gateway itself is fictional.
export const houston = { lat: 29.558195, lon: -95.088562 }
export function direction(lat: number, lon: number): [number, number, number] {
  const r = Math.cos(lat * rad)
  return [
    r * Math.cos(lon * rad),
    Math.sin(lat * rad),
    -r * Math.sin(lon * rad),
  ]
}
// USNO approximate solar coordinates, Greenwich mean sidereal rotation.
export function solarPosition(ms: number) {
  const d = ms / 86400000 - 10957.5
  const g = (357.529 + 0.98560028 * d) * rad
  const lambda =
    (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) *
    rad
  const epsilon = (23.439 - 0.00000036 * d) * rad
  const ra =
    Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda)) / rad
  const lat = Math.asin(Math.sin(epsilon) * Math.sin(lambda)) / rad
  const lon =
    ((((ra - 280.46061837 - 360.98564736629 * d + 180) % 360) + 360) % 360) -
    180
  return { lat, lon, vector: direction(lat, lon) }
}
export const tilt = houston.lat * rad
export const yaw = -(90 + houston.lon) * rad
