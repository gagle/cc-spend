// Fresnel rim overlay: same transform path as the PBR material, so it layers on without z-fighting.
varying vec3 vNormalW;
varying vec3 vViewW;

void main() {
  vec4 local = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 world = modelMatrix * local;
  vNormalW = normalize(mat3(modelMatrix) * n);
  vViewW = cameraPosition - world.xyz;
  vec4 mvPosition = modelViewMatrix * local;
  gl_Position = projectionMatrix * mvPosition;
}
