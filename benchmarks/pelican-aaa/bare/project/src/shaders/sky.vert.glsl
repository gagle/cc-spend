// Procedural sky dome: rotation-only view so it stays at infinity for any camera.
varying vec3 vDir;

void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww; // depth = far plane
}
