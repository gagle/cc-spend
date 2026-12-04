// Screen-space ambient occlusion (scalable obscurance style) from the scene depth buffer.
// View-space positions are rebuilt from depth; normals come from position derivatives.
uniform sampler2D tDepth;
uniform mat4 uProjection;
uniform mat4 uInvProjection;
uniform float uRadius;
uniform float uIntensity;
uniform float uBias;
uniform float uAspect;

varying vec2 vUv;

vec3 viewPosition(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 p = uInvProjection * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float depth = texture2D(tDepth, vUv).x;
  if (depth >= 0.99999) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec3 P = viewPosition(vUv);
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  if (dot(N, P) > 0.0) N = -N;

  // Projected radius in UV units.
  float rs = uRadius * uProjection[1][1] * 0.5 / max(-P.z, 0.1);
  rs = min(rs, 0.12);
  float rot = hash12(gl_FragCoord.xy) * 6.2831853;
  const int SAMPLES = 14;
  float occ = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float fi = float(i);
    float a = fi * 2.3999632 + rot;
    float r = (fi + 0.5) / float(SAMPLES);
    vec2 offs = vec2(cos(a) / uAspect, sin(a)) * rs * r;
    vec3 S = viewPosition(vUv + offs);
    vec3 v = S - P;
    float vv = dot(v, v);
    float range = smoothstep(uRadius * 2.0, uRadius * 0.5, sqrt(vv));
    occ += max(0.0, dot(v, N) - uBias * -P.z) / (vv + 0.01) * range;
  }
  occ = occ / float(SAMPLES) * uRadius * uIntensity;
  float ao = clamp(1.0 - occ, 0.0, 1.0);
  gl_FragColor = vec4(vec3(ao), 1.0);
}
