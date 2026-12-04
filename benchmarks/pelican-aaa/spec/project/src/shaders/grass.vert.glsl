// Grass blade: per-instance root/height/width/rotation/phase; wind bend ∝ height², noise gusts.
#include <fog_pars_vertex>

uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStrength;

attribute vec3 aOffset; // root position (world)
attribute vec4 aParams; // height, width, rotation, phase

varying float vH;
varying float vVar;
varying vec3 vNormal;
varying vec3 vWorld;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}

void main() {
  float h = aParams.x, w = aParams.y, rot = aParams.z, ph = aParams.w;
  float t = position.y;
  float c = cos(rot), s = sin(rot);
  vec3 side = vec3(c, 0.0, -s);
  vec3 facing = vec3(s, 0.0, c);

  // Wind: travelling gust field + per-blade flutter.
  vec2 wd = normalize(uWindDir);
  vec2 wp = aOffset.xz * 0.045 - wd * uTime * 0.9;
  float gust = vnoise(wp) * 0.75 + vnoise(wp * 2.7 + 7.0) * 0.35;
  float flutter = sin(uTime * 3.1 + ph * 6.2832 + dot(aOffset.xz, vec2(0.37, 0.23))) * 0.12;
  float bend = (0.12 + gust * gust * 1.1 + flutter) * uWindStrength;
  // Natural lean of each blade toward its facing side.
  vec3 lean = facing * (0.25 * (ph - 0.5));
  vec3 bendDir = vec3(wd.x, 0.0, wd.y) * bend + lean;

  float k = t * t; // bend ∝ height²
  vec3 p = side * (position.x * w);
  p += bendDir * (k * h);
  p.y += t * h * (1.0 - 0.3 * min(dot(bendDir, bendDir), 1.0) * k);

  vec3 world = aOffset + p;
  vWorld = world;
  vH = t;
  vVar = fract(ph * 7.31);
  // Normal: blade face, tilted back by the bend, rounded across the width.
  // Blend toward up so the field shades like the ground under it (no dark edge-on blades).
  vec3 bladeN = normalize(facing - bendDir * 0.6 * t + side * position.x * 1.2);
  vNormal = normalize(mix(bladeN, vec3(0.0, 1.0, 0.0), 0.55));

  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
