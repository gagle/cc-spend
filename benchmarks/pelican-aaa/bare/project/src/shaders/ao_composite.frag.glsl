// Blurs the half-resolution AO with depth-aware weights and multiplies it into the scene colour.
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tAO;
uniform sampler2D tDepth;
uniform vec2 uAOTexel;
uniform float uStrength;
uniform float uNear;
uniform float uFar;

varying vec2 vUv;

float linearDepth(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}

void main() {
  vec4 color = texture2D(tColor, vUv);
  float z0 = linearDepth(vUv);
  float sum = 0.0;
  float wsum = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * uAOTexel;
      float z = linearDepth(uv);
      float w = exp(-abs(z - z0) / (0.05 * z0 + 0.05)) * exp(-float(x * x + y * y) * 0.18);
      sum += texture2D(tAO, uv).r * w;
      wsum += w;
    }
  }
  float ao = sum / max(wsum, 1e-4);
  gl_FragColor = vec4(color.rgb * mix(1.0, ao, uStrength), color.a);
}
