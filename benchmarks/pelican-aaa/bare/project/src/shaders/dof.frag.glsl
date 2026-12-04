// Depth of field: circle-of-confusion from linear depth, golden-angle gather with bleed protection.
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uFocus;
uniform float uAperture;
uniform float uMaxBlur;
uniform float uNear;
uniform float uFar;

varying vec2 vUv;

float linearDepth(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}

float coc(float z) {
  return clamp(abs(z - uFocus) / max(z, 0.001) * uAperture, 0.0, 1.0) * uMaxBlur;
}

void main() {
  float z0 = linearDepth(vUv);
  float c0 = coc(z0);
  vec4 base = texture2D(tColor, vUv);
  if (c0 < 0.5) {
    gl_FragColor = base;
    return;
  }
  vec3 sum = base.rgb;
  float wsum = 1.0;
  const int TAPS = 28;
  for (int i = 1; i < TAPS; i++) {
    float fi = float(i);
    float r = sqrt(fi / float(TAPS)) * c0;
    float a = fi * 2.3999632;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
    float z = linearDepth(uv);
    float c = coc(z);
    // In-focus foreground must not bleed onto a blurred background.
    float w = z < z0 ? smoothstep(r - 1.0, r + 1.0, c) : 1.0;
    sum += texture2D(tColor, uv).rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(sum / wsum, base.a);
}
