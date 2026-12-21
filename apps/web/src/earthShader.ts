// One lighting model for the boot renderer and the React Three Fiber scene.
// Both call these functions, so the handoff between them cannot change color.
// Everything is in Earth-fixed coordinates with a unit-radius planet.
export const shell = 1.16
export const earthShader = /* glsl */ `
uniform sampler2D day, data;
uniform vec3 sun;

vec3 encode(vec3 c) {
  c = 1. - exp(-1.5 * c);
  return pow(c, vec3(1. / 2.2));
}
float grain(vec2 p) {
  return (fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
}
// Scattered sunlight: blue by day, amber through the terminator.
vec3 airlight(float h) {
  vec3 tint = mix(vec3(.95, .5, .3), vec3(.17, .47, 1.), smoothstep(-.12, .1, h));
  return tint * smoothstep(-.24, .18, h);
}
vec3 surface(vec2 uv, vec3 n, vec3 v) {
  vec3 albedo = pow(texture(day, uv).rgb, vec3(2.2));
  vec3 maps = texture(data, uv).rgb;
  float h = dot(n, sun);
  float rim = 1. - clamp(dot(n, v), 0., 1.);
  // Sample clouds a little sunward to drop their shadow on the ground.
  vec3 east = normalize(vec3(n.z, 1e-5, -n.x));
  vec3 north = cross(n, east);
  vec2 toward = vec2(dot(sun, east) * .5 / max(.2, length(n.xz)), -dot(sun, north)) * .0022;
  float cloud = smoothstep(.1, .95, maps.g);
  float shade = smoothstep(.1, .95, texture(data, uv + toward).g);

  float sunlight = max(h, 0.);
  vec3 ground = mix(albedo * 1.25, albedo * .6 + vec3(.002, .012, .03), maps.b);
  vec3 lit = ground * (1. - .5 * shade) * (.05 + 1.5 * sunlight);
  vec3 halfway = normalize(sun + v);
  float glint = pow(max(dot(n, halfway), 0.), 90.) * .55 + pow(max(dot(n, halfway), 0.), 14.) * .07;
  lit += maps.b * (1. - cloud) * glint * vec3(1., .86, .66) * smoothstep(0., .2, h);
  vec3 cloudLight = mix(vec3(1., .74, .56), vec3(1.), smoothstep(0., .25, h)) * (.03 + 1.15 * sunlight);
  lit = mix(lit, cloudLight, cloud * .88);

  // Moonlit land keeps the night side legible beneath the city lights.
  vec3 dark = albedo * mix(vec3(.075, .095, .14), vec3(.05, .06, .075), maps.b) + vec3(.0012, .003, .007) + cloud * vec3(.017, .023, .034);
  float city = smoothstep(.13, .85, maps.r);
  dark += (vec3(1., .5, .17) * city * 1.5 + vec3(1., .85, .6) * city * city * 2.) * (1. - .55 * cloud);

  vec3 color = mix(dark, lit, smoothstep(-.12, .1, h));
  color += airlight(h) * (.02 + .8 * pow(rim, 3.6));
  color += vec3(.015, .05, .12) * pow(rim, 5.);
  return color;
}
// Glow along a ray that misses the planet, from its closest approach.
vec4 glow(vec3 origin, vec3 ray) {
  vec3 p = origin - ray * dot(origin, ray);
  float r = length(p);
  float x = max(r - 1., 0.);
  float density = exp(-x * 75.) * .8 + exp(-x * 24.) * .16;
  density *= smoothstep(${shell.toFixed(2)}, 1.05, r);
  vec3 c = encode((airlight(dot(p / r, sun)) + vec3(.015, .05, .12)) * density);
  return vec4(c, max(c.r, max(c.g, c.b)));
}
`
