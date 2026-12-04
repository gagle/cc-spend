// Lake surface: small vertex swell, projective coordinates for the planar reflection.
uniform mat4 uTextureMatrix;
uniform float uTime;

varying vec4 vReflCoord;
varying vec3 vWorld;

#include <fog_pars_vertex>

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y += sin(world.x * 0.12 + uTime * 0.9) * 0.03 + sin(world.z * 0.17 - uTime * 0.7) * 0.025;
  vWorld = world.xyz;
  vReflCoord = uTextureMatrix * world;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
