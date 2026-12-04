// Procedural sky with day-night cycle: atmosphere gradient, sun, moon, stars and clouds.
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uTime;
uniform float uDay;        // 0 night .. 1 day
uniform float uSunset;     // 0 .. 1 strength of golden hour tint
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform float uCloudCover;

varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}

vec3 stars(vec3 dir) {
  vec3 p = dir * 220.0;
  vec3 cell = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash13(cell);
  if (h < 0.955) return vec3(0.0);
  vec3 offs = vec3(hash13(cell + 1.3), hash13(cell + 7.1), hash13(cell + 3.7)) - 0.5;
  float d = length(f - offs * 0.6);
  float tw = 0.6 + 0.4 * sin(uTime * (1.5 + h * 6.0) + h * 100.0);
  float b = smoothstep(0.14, 0.0, d) * (0.4 + (h - 0.955) * 60.0) * tw;
  vec3 tint = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.7), hash13(cell + 2.9));
  return tint * b;
}

void main() {
  vec3 dir = normalize(vDir);
  float up = dir.y;
  float h = max(up, 0.0);

  // Atmosphere gradient.
  float horizonBlend = pow(1.0 - h, 4.0);
  vec3 col = mix(uZenith, uHorizon, horizonBlend);

  // Sun scattering (Mie-like glow) and golden horizon band near the sun.
  float sd = max(dot(dir, uSunDir), 0.0);
  float sunUp = smoothstep(-0.25, 0.1, uSunDir.y);
  col += uSunColor * pow(sd, 6.0) * 0.35 * sunUp;
  col += uSunColor * pow(sd, 64.0) * 0.8 * sunUp;
  vec3 sunsetTint = vec3(1.0, 0.42, 0.15);
  col = mix(col, col * 0.4 + sunsetTint * 0.9, uSunset * pow(1.0 - h, 6.0) * (0.35 + 0.65 * pow(sd, 2.0)));

  // Below horizon: darker ground haze.
  col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, up));

  // Stars.
  float night = 1.0 - uDay;
  if (night > 0.01 && up > 0.0) {
    col += stars(dir) * night * smoothstep(0.0, 0.25, up);
    // Faint milky band.
    float band = exp(-pow(dot(dir, normalize(vec3(0.3, 0.5, 0.8))) * 4.0, 2.0));
    col += vec3(0.05, 0.06, 0.09) * band * fbm(dir.xz * 8.0 + dir.y * 3.0) * night;
  }

  // Sun disk (HDR, drives the bloom).
  float sunDisk = smoothstep(0.99955, 0.99975, dot(dir, uSunDir));
  col += uSunColor * sunDisk * 40.0 * smoothstep(-0.05, 0.02, uSunDir.y);

  // Moon disk with craters and phase lit by the sun.
  float md = dot(dir, uMoonDir);
  if (md > 0.995) {
    vec3 mUp = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)) + 1e-4);
    vec3 mRight = cross(mUp, uMoonDir);
    vec2 uv = vec2(dot(dir - uMoonDir, mUp), dot(dir - uMoonDir, mRight)) / 0.035;
    float r2 = dot(uv, uv);
    if (r2 < 1.0) {
      vec3 n = normalize(uv.x * mUp + uv.y * mRight - sqrt(1.0 - r2) * uMoonDir);
      float lit = clamp(dot(n, uSunDir) * 1.5 + 0.15, 0.04, 1.0);
      float craters = 0.75 + 0.25 * fbm(uv * 3.0 + 4.0);
      float edge = smoothstep(1.0, 0.92, r2);
      col = mix(col, vec3(0.95, 0.93, 0.85) * craters * lit * 2.2, edge * smoothstep(-0.05, 0.05, uMoonDir.y));
    }
  }
  float moonGlow = pow(max(md, 0.0), 300.0) * 0.25 + pow(max(md, 0.0), 24.0) * 0.05;
  col += vec3(0.6, 0.7, 0.9) * moonGlow * night * smoothstep(-0.05, 0.1, uMoonDir.y);

  // Clouds on a virtual plane.
  if (up > 0.01) {
    vec2 cp = dir.xz / (up + 0.08) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
    float c = fbm(cp);
    c = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.35, c);
    float thick = fbm(cp * 2.0 + 3.0);
    vec3 cloudLit = mix(uHorizon * 0.9, uSunColor * 1.1 + uZenith * 0.3, 0.5 + 0.5 * sd);
    cloudLit = mix(cloudLit, vec3(0.03, 0.035, 0.055), night);
    vec3 cloudCol = mix(cloudLit, cloudLit * 0.55, thick);
    col = mix(col, cloudCol, c * smoothstep(0.01, 0.2, up) * 0.85);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
