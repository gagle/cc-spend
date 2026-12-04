// Fresnel rim overlay (D5): same geometry as the PBR base mesh, additive pass.
// Works on plain and skinned meshes (USE_SKINNING is set by three.js for SkinnedMesh).
#include <common>
#include <skinning_pars_vertex>

varying vec3 vNormalV;
varying vec3 vViewV;

void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vNormalV = normalize(normalMatrix * objectNormal);
  vViewV = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
