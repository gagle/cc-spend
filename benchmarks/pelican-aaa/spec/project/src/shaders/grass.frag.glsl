// Grass blade: base → tip gradient, sun lambert (wrapped, both faces) + back-light translucency, hemisphere fill, fog.
#include <common>
#include <fog_pars_fragment>

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uSkyColor;
uniform vec3 uGroundColor;
uniform float uHemiIntensity;
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uDry;

varying float vH;
varying float vVar;
varying vec3 vNormal;
varying vec3 vWorld;

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n.xz = -n.xz; // other face: mirror horizontal part, keep the up bias
  vec3 albedo = mix(uBase, mix(uTip, uDry, smoothstep(0.6, 1.0, vVar) * 0.7), smoothstep(0.0, 1.0, vH));

  vec3 v = normalize(cameraPosition - vWorld);
  float ndl = dot(n, uSunDir);
  float diffuse = max(ndl, 0.0) * 0.75 + max(-ndl, 0.0) * 0.2 + 0.15; // thin blade: some light passes through
  float trans = pow(max(dot(-v, uSunDir), 0.0), 6.0) * vH * 1.6;
  vec3 hemi = mix(uGroundColor, uSkyColor, 0.5 + 0.5 * n.y) * uHemiIntensity;

  vec3 col = albedo * (uSunColor * uSunIntensity * (diffuse + trans) + hemi) * RECIPROCAL_PI;
  col *= mix(0.4, 1.0, vH); // ambient occlusion near the ground

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
