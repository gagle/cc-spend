// Lake surface: analytic wave normal + scrolling noise ripples, fresnel mix of planar reflection
// and deep/shallow colour, sun specular, shore foam, fog.
#include <common>
#include <fog_pars_fragment>

uniform float uTime;
uniform sampler2D uReflection;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform float uRadius;
uniform vec2 uCenter;

varying vec3 vWorld;
varying vec4 vReflUv;
varying float vDepth;
varying float vDamp;

const vec4 W0 = vec4(0.83, 0.55, 9.0, 0.060);
const vec4 W1 = vec4(-0.45, 0.89, 5.3, 0.035);
const vec4 W2 = vec4(0.99, -0.12, 3.1, 0.020);
const vec4 W3 = vec4(-0.70, -0.71, 1.9, 0.012);

// d(height)/d(x,z) of one sine wave.
vec2 waveSlope(vec4 w, vec2 p, float t) {
  vec2 dir = normalize(w.xy);
  float k = 6.2831853 / w.z;
  float c = sqrt(9.81 / k);
  float f = k * (dot(dir, p) - c * t);
  return dir * (w.w * k * cos(f));
}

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

// Slope of scrolling ripple noise by central differences.
vec2 rippleSlope(vec2 p) {
  const float e = 0.05;
  vec2 a = p * 1.7 + vec2(uTime * 0.35, uTime * 0.21);
  vec2 b = p * 3.9 - vec2(uTime * 0.27, -uTime * 0.4);
  float hx = vnoise(a + vec2(e, 0)) - vnoise(a - vec2(e, 0)) + 0.5 * (vnoise(b + vec2(e, 0)) - vnoise(b - vec2(e, 0)));
  float hz = vnoise(a + vec2(0, e)) - vnoise(a - vec2(0, e)) + 0.5 * (vnoise(b + vec2(0, e)) - vnoise(b - vec2(0, e)));
  return vec2(hx, hz) / (2.0 * e) * 0.035;
}

void main() {
  vec2 c = vWorld.xz - uCenter;
  if (length(c) > uRadius) discard;

  vec2 p = vWorld.xz;
  vec2 s = (waveSlope(W0, p, uTime) + waveSlope(W1, p, uTime) + waveSlope(W2, p, uTime) + waveSlope(W3, p, uTime)) * vDamp;
  s += rippleSlope(p);
  vec3 n = normalize(vec3(-s.x, 1.0, -s.y));

  vec3 v = normalize(cameraPosition - vWorld);
  float ndv = max(dot(n, v), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  // Planar reflection, UV distorted by the surface normal.
  vec2 uv = vReflUv.xy / vReflUv.w + n.xz * 0.045;
  vec3 refl = texture2D(uReflection, clamp(uv, 0.001, 0.999)).rgb;

  // Body colour: shallow → deep by depth, lit by the sun height.
  float lightAmt = 0.15 + 0.85 * clamp(uSunDir.y * 2.0 + 0.2, 0.0, 1.0);
  vec3 body = mix(uShallow, uDeep, smoothstep(0.2, 3.0, vDepth)) * lightAmt;
  vec3 col = mix(body, refl, fresnel);

  // Sun specular (Blinn-Phong, tight + broad lobes).
  vec3 h = normalize(uSunDir + v);
  float nh = max(dot(n, h), 0.0);
  float sunUp = smoothstep(-0.02, 0.08, uSunDir.y);
  col += uSunColor * (pow(nh, 900.0) * 12.0 + pow(nh, 120.0) * 0.6) * sunUp;

  // Shore foam band.
  float foam = (1.0 - smoothstep(0.0, 0.14, vDepth)) * smoothstep(0.35, 0.75, vnoise(p * 3.0 + uTime * 0.5));
  col = mix(col, vec3(0.8, 0.85, 0.85) * lightAmt, foam * 0.45);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
