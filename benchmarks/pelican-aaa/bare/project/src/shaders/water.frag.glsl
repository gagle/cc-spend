// Water: layered wave normals, planar reflection with distortion, fresnel, depth tint, shore foam, sun glint.
uniform sampler2D uReflection;
uniform float uUseReflection;
uniform sampler2D uHeightTex;
uniform vec2 uTerrainOrigin;
uniform float uTerrainSize;
uniform float uTexScale;
uniform float uTexelHalf;
uniform float uWaterLevel;
uniform float uTime;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbient;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;

varying vec4 vReflCoord;
varying vec3 vWorld;

#include <fog_pars_fragment>

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Sum of directional waves: returns the surface gradient (dh/dx, dh/dz).
vec2 waveGradient(vec2 p, float t) {
  vec2 g = vec2(0.0);
  const int N = 6;
  float amp = 0.08;
  float freq = 0.35;
  float speed = 1.1;
  for (int i = 0; i < N; i++) {
    float a = float(i) * 2.399 + 0.6;
    vec2 d = vec2(cos(a), sin(a));
    float phase = dot(d, p) * freq + t * speed;
    g += d * cos(phase) * amp * freq;
    amp *= 0.62;
    freq *= 1.75;
    speed *= 1.25;
  }
  return g;
}

void main() {
  vec2 p = vWorld.xz;
  vec2 g = waveGradient(p, uTime);
  // Fine ripples from scrolling noise.
  float e = 0.15;
  vec2 q = p * 1.6 + vec2(uTime * 0.35, uTime * 0.21);
  float n0 = vnoise(q);
  g += vec2(vnoise(q + vec2(e, 0.0)) - n0, vnoise(q + vec2(0.0, e)) - n0) / e * 0.035;
  vec2 q2 = p * 3.7 - vec2(uTime * 0.27, uTime * 0.41);
  float m0 = vnoise(q2);
  g += vec2(vnoise(q2 + vec2(e, 0.0)) - m0, vnoise(q2 + vec2(0.0, e)) - m0) / e * 0.015;
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));

  vec3 V = normalize(cameraPosition - vWorld);
  float NdV = max(dot(N, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);

  // Depth from the terrain heightfield.
  vec2 uv = (p - uTerrainOrigin) / uTerrainSize * uTexScale + uTexelHalf;
  float ground = texture2D(uHeightTex, uv).x;
  float depth = max(uWaterLevel - ground, 0.0);

  // Reflection.
  vec3 R = reflect(-V, N);
  vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0, 1.0), 0.6));
  vec3 refl = skyRefl;
  if (uUseReflection > 0.5) {
    vec2 ruv = vReflCoord.xy / vReflCoord.w + N.xz * 0.035;
    refl = texture2D(uReflection, ruv).rgb;
  }

  // Body colour: shallow turquoise to deep blue-green, lit by the scene light.
  vec3 deep = vec3(0.01, 0.06, 0.08);
  vec3 shallow = vec3(0.06, 0.28, 0.26);
  vec3 body = mix(shallow, deep, smoothstep(0.0, 4.0, depth));
  vec3 L = normalize(uLightDir);
  vec3 lit = body * (uAmbient * 0.9 + uLightColor * max(L.y, 0.0) * 0.25);
  // Sub-surface scattering on wave crests facing the light.
  lit += vec3(0.02, 0.12, 0.1) * uLightColor * 0.15 * pow(max(dot(V, -L), 0.0), 4.0) * smoothstep(0.0, 0.2, g.x + g.y);

  vec3 col = mix(lit, refl, fresnel);

  // Sun glint.
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 600.0) * 18.0 + pow(max(dot(N, H), 0.0), 60.0) * 0.25;
  col += uLightColor * spec * step(0.0, L.y);

  // Shoreline foam.
  float foamBand = smoothstep(0.55, 0.0, depth);
  float foamNoise = vnoise(p * 2.5 + vec2(uTime * 0.3, -uTime * 0.2)) * vnoise(p * 6.0 - uTime * 0.4);
  float foam = foamBand * smoothstep(0.12, 0.35, foamNoise + foamBand * 0.25 + sin(depth * 18.0 - uTime * 2.0) * 0.08);
  col = mix(col, (uAmbient + uLightColor * max(L.y, 0.0) * 0.3) * 0.9, foam * 0.8);

  float alpha = mix(0.75, 1.0, smoothstep(0.0, 1.2, depth));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
