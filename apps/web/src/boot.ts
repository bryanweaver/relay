// Draws Earth before React exists. The page's first request pair is the two
// small maps, and this module has no imports beyond shared constants, so the
// planet is ready by the time the dashboard has somewhere to put it.
import { bearing, elevation, distance, radius } from './sceneView'
import { solarPosition, tilt, yaw } from './solar'
import { earthShader, shell } from './earthShader'

export async function loadBitmap(src: string, priority?: 'high' | 'low') {
  const response = await fetch(import.meta.env.BASE_URL + src, { priority })
  if (!response.ok) throw Error('Missing map: ' + src)
  // Decode off the main thread and leave colors to the shader.
  return createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
}
export type Maps = [ImageBitmap, ImageBitmap]
// Bitmaps are read synchronously once they arrive, avoiding a Suspense pass.
export const startup: { maps?: Maps } = {}
export const lowMaps: Promise<Maps> = Promise.all([
  loadBitmap('earth-low.webp', 'high'),
  loadBitmap('earth-data-low.jpg', 'high'),
]).then((maps) => (startup.maps = maps))
lowMaps.catch(() => {})

// The canvas covers the atmosphere as well as the planet's disc.
export const extent = 1.2
const d = distance / radius
const edge = extent / Math.sqrt(d * d - 1)
const vertex = `#version 300 es
in vec2 corner; out vec2 at;
void main(){ at = corner; gl_Position = vec4(corner, 0., 1.); }`
const fragment = `#version 300 es
precision highp float;
in vec2 at; out vec4 color;
uniform mat3 view;
${earthShader}
void main(){
  vec3 origin = view * vec3(0., 0., ${d.toFixed(6)});
  vec3 ray = normalize(view * vec3(at * ${edge.toFixed(6)}, -1.));
  float b = dot(origin, ray);
  float r = length(origin - ray * b);
  color = glow(origin, ray);
  float cover = clamp((1. - r) / fwidth(r) + .5, 0., 1.);
  if (cover > 0.) {
    vec3 n = normalize(origin + ray * (-b - sqrt(max(0., 1. - r * r))));
    vec2 uv = vec2(.5 - atan(n.z, n.x) / 6.28318531, .5 - asin(clamp(n.y, -1., 1.)) / 3.14159265);
    color = mix(color, vec4(encode(surface(uv, n, -ray)), 1.), cover);
  }
  color.rgb += grain(gl_FragCoord.xy) * color.a;
}`

// Columns map camera axes into Earth-fixed axes (inverse scene orientation).
function cameraBasis() {
  const [sa, ca, se, ce] = [
    Math.sin(bearing),
    Math.cos(bearing),
    Math.sin(elevation),
    Math.cos(elevation),
  ]
  const [st, ct, sy, cy] = [
    Math.sin(tilt),
    Math.cos(tilt),
    Math.sin(yaw),
    Math.cos(yaw),
  ]
  const local = ([x, y, z]: number[]) => {
    const y1 = y * ct + z * st,
      z1 = z * ct - y * st
    return [x * cy - z1 * sy, y1, x * sy + z1 * cy]
  }
  return [
    [ca, 0, -sa],
    [-sa * se, ce, -ca * se],
    [sa * ce, se, ca * ce],
  ].flatMap(local)
}

let painted: Promise<HTMLCanvasElement | null> | undefined
export function bootEarth() {
  return (painted ??= paint().catch(() => null))
}
async function paint() {
  const canvas = document.createElement('canvas')
  const scale = Math.min(devicePixelRatio || 1, 2)
  canvas.width = canvas.height = Math.min(
    1100,
    Math.max(360, Math.round(innerHeight * 0.45 * scale)),
  )
  const gl = canvas.getContext('webgl2', {
    preserveDrawingBuffer: true,
    antialias: false,
    depth: false,
  })
  if (!gl) return null
  // Compile while the maps are still in flight.
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.bindAttribLocation(program, 0, 'corner')
  gl.linkProgram(program)
  const maps = await lowMaps
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error('Boot shader error: ' + gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  )
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  maps.forEach((map, i) => {
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.uniform1i(gl.getUniformLocation(program, i ? 'data' : 'day'), i)
  })
  gl.uniform3fv(
    gl.getUniformLocation(program, 'sun'),
    solarPosition(Math.floor(Date.now() / 60000) * 60000).vector,
  )
  gl.uniformMatrix3fv(
    gl.getUniformLocation(program, 'view'),
    false,
    cameraBasis(),
  )
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  return canvas
}
export { shell }
