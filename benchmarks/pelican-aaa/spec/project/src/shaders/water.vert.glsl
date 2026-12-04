// Lake surface: sum of 4 directional sine waves (Gerstner-style crest sharpening).
#include <fog_pars_vertex>

uniform float uTime;
uniform mat4 uTextureMatrix;

attribute float aDepth;

varying vec3 vWorld;
varying vec4 vReflUv;
varying float vDepth;
varying float vDamp;

// dir.xy, wavelength, amplitude
const vec4 W0 = vec4(0.83, 0.55, 9.0, 0.060);
const vec4 W1 = vec4(-0.45, 0.89, 5.3, 0.035);
const vec4 W2 = vec4(0.99, -0.12, 3.1, 0.020);
const vec4 W3 = vec4(-0.70, -0.71, 1.9, 0.012);

vec3 gerstner(vec4 w, vec2 p, float t) {
  float k = 6.2831853 / w.z;
  float c = sqrt(9.81 / k);
  float f = k * (dot(normalize(w.xy), p) - c * t);
  float q = 0.5; // steepness: pulls points toward crests
  return vec3(normalize(w.xy) * (q * w.w * cos(f)), w.w * sin(f));
}

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  // Damp waves in very shallow water so the shoreline stays clean.
  vDamp = smoothstep(0.0, 1.2, aDepth);
  vec2 p = world.xz;
  vec3 d = gerstner(W0, p, uTime) + gerstner(W1, p, uTime) + gerstner(W2, p, uTime) + gerstner(W3, p, uTime);
  world.xz += d.xy * vDamp;
  world.y += d.z * vDamp;

  vWorld = world.xyz;
  vDepth = aDepth;
  // Reflection UV from the undisplaced plane point (stable projective lookup).
  vReflUv = uTextureMatrix * vec4(world.x, 0.0, world.z, 1.0);

  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
