// Grass shading: tip gradient, dry patches, wild flowers, diffuse + translucency, bike contact shadow.
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbient;
uniform vec3 uBikePos;

varying float vT;
varying float vRand;
varying vec3 vNormal;
varying vec3 vTerrainN;
varying vec3 vWorld;
varying float vDry;

#include <fog_pars_fragment>

void main() {
  vec3 base = mix(vec3(0.03, 0.08, 0.015), vec3(0.24, 0.42, 0.09), smoothstep(0.0, 1.0, vT));
  base = mix(base, base * vec3(1.15, 0.95, 0.75), vRand * 0.5);
  vec3 dry = mix(vec3(0.12, 0.1, 0.04), vec3(0.62, 0.52, 0.26), vT);
  base = mix(base, dry, vDry * 0.75);

  // Sparse wild flowers on blade tips.
  if (vRand < 0.012 && vT > 0.82) {
    float k = fract(vRand * 397.0);
    base = k < 0.33 ? vec3(0.95, 0.92, 0.85) : (k < 0.66 ? vec3(0.95, 0.75, 0.1) : vec3(0.55, 0.3, 0.85));
  }

  vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorld);

  float diff = max(dot(N, L), 0.0) * 0.45 + max(dot(vTerrainN, L), 0.0) * 0.55;
  float trans = pow(max(dot(V, -L), 0.0), 3.0) * vT * 0.9;
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 24.0) * 0.08 * vT;

  // Soft contact shadow under the bike (grass does not sample the shadow map).
  vec2 shadowCenter = uBikePos.xz - L.xz / max(L.y, 0.25) * 0.9;
  float shadow = mix(0.35, 1.0, smoothstep(0.35, 1.2, length(vWorld.xz - shadowCenter)));
  shadow = mix(1.0, shadow, step(0.05, L.y));

  float ao = mix(0.3, 1.0, vT);
  vec3 light = uAmbient * ao * 0.9 + uLightColor * (diff + trans) * shadow * 0.3183;
  vec3 col = base * light + uLightColor * spec * shadow;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
