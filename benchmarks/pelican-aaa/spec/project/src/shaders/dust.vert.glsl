// Wheel dust (T07): world-space Points, size attenuation, grows and fades with age.
#include <common>
#include <fog_pars_vertex>

attribute float aAge;   // 0..1 normalized life, > 1 = dead
attribute float aSize;  // m
uniform float uScale;   // drawing-buffer height * 0.5 (px per unit at 1 m, fov ≈ 2·atan(1))
uniform float uFocal;   // projection[1][1]

varying float vAlpha;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float alive = step(aAge, 1.0);
  float grow = 0.45 + 1.4 * sqrt(clamp(aAge, 0.0, 1.0));
  gl_PointSize = alive * aSize * grow * uScale * uFocal / max(0.05, -mvPosition.z);
  vAlpha = alive * smoothstep(0.0, 0.08, aAge) * pow(1.0 - clamp(aAge, 0.0, 1.0), 1.6);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
