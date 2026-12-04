// Procedural sky: gradient, horizon tint, sun, moon, stars.
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunTint;   // sunset scattering colour (already scaled by dusk amount)
uniform vec3 uSunColor;
uniform float uNight;    // 0 day .. 1 full night

varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i), n100 = hash13(i + vec3(1, 0, 0));
  float n010 = hash13(i + vec3(0, 1, 0)), n110 = hash13(i + vec3(1, 1, 0));
  float n001 = hash13(i + vec3(0, 0, 1)), n101 = hash13(i + vec3(1, 0, 1));
  float n011 = hash13(i + vec3(0, 1, 1)), n111 = hash13(i + vec3(1, 1, 1));
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
             mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}

vec3 stars(vec3 d) {
  vec3 p = d * 180.0;
  vec3 c = floor(p);
  float h = hash13(c);
  if (h < 0.975) return vec3(0.0);
  vec3 o = vec3(hash13(c + 1.7), hash13(c + 4.3), hash13(c + 9.1)) * 0.5 + 0.25;
  vec3 s = normalize(c + o);
  float dist = length(d - s);
  float size = mix(0.0012, 0.0032, hash13(c + 2.9));
  float core = smoothstep(size, 0.0, dist);
  float twinkle = 0.65 + 0.35 * sin(uTime * (1.5 + 3.0 * hash13(c + 5.5)) + h * 400.0);
  float bright = pow(hash13(c + 7.3), 3.0) * 5.0 + 0.6;
  vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.88, 0.7), hash13(c + 3.1));
  return tint * core * bright * twinkle;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float up = max(y, 0.0);

  // Base gradient (Rayleigh-like: bluer at zenith, paler at horizon).
  vec3 col = mix(uZenith, uHorizon, pow(1.0 - up, 4.0));

  // Sunset/sunrise scattering on the sun side of the horizon.
  vec2 sxz = normalize(uSunDir.xz + 1e-5);
  float side = max(dot(normalize(d.xz + 1e-5), sxz), 0.0);
  col += uSunTint * pow(side, 3.0) * pow(1.0 - up, 6.0);

  // Below the horizon: fade to a darker haze (normally hidden by terrain).
  col = mix(col, uHorizon * 0.45, smoothstep(0.0, -0.25, y));

  float aboveHorizon = smoothstep(-0.02, 0.01, y);

  // Sun disc + glow.
  float sc = max(dot(d, uSunDir), 0.0);
  float sd = length(d - uSunDir);
  float sunUp = smoothstep(-0.12, 0.02, uSunDir.y);
  vec3 sun = uSunColor * (smoothstep(0.022, 0.018, sd) * 30.0 + pow(sc, 350.0) * 2.5 + pow(sc, 24.0) * 0.35);
  col += sun * sunUp * aboveHorizon;

  // Moon disc with procedural maria + soft halo.
  float md = length(d - uMoonDir);
  float moonUp = smoothstep(-0.05, 0.05, uMoonDir.y);
  vec3 local = (d - uMoonDir) * 90.0;
  float maria = noise3(local) * 0.6 + noise3(local * 2.7) * 0.4;
  float disc = smoothstep(0.026, 0.023, md);
  vec3 moon = vec3(0.85, 0.88, 0.95) * (0.55 + 0.45 * smoothstep(0.35, 0.75, maria)) * 1.6 * disc;
  moon += vec3(0.35, 0.42, 0.6) * (exp(-md * 25.0) * 0.12 + pow(max(dot(d, uMoonDir), 0.0), 600.0) * 0.4);
  col += moon * moonUp * aboveHorizon * mix(0.25, 1.0, uNight);

  // Stars: fade in at night, fade near the horizon, hidden behind the moon.
  float starFade = uNight * smoothstep(0.0, 0.18, y) * (1.0 - disc);
  col += stars(d) * starFade;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
