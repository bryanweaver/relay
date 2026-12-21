// One camera model for the startup canvas and the perspective renderer.
export const radius = 1.51
export const distance = 6.95
export const fov = 37
export const bearing = 0.85
export const elevation = 0.095
export const eye: [number, number, number] = [
  Math.sin(bearing) * Math.cos(elevation) * distance,
  Math.sin(elevation) * distance,
  Math.cos(bearing) * Math.cos(elevation) * distance,
]
// Planet diameter as a fraction of the viewport height.
export const diameter =
  radius /
  (Math.sqrt(distance ** 2 - radius ** 2) * Math.tan((fov * Math.PI) / 360))
