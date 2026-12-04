// Dust puffs from the wheels: perspective-sized point sprites with per-particle life.
attribute float aLife;   // 0 = new, 1 = dead
attribute float aSize;
attribute float aSeed;

uniform float uPixelScale;

varying float vLife;
varying float vSeed;

#include <fog_pars_vertex>

void main() {
  vLife = aLife;
  vSeed = aSeed;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float grow = mix(0.4, 1.6, aLife);
  gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * grow * uPixelScale / max(-mvPosition.z, 0.1);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
