// Sky dome: sphere centred on the camera, rendered from inside (BackSide).
varying vec3 vDir;

void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
