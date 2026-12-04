// Soft round dust sprite tinted with the road colour.
#include <common>
#include <fog_pars_fragment>

uniform vec3 uColor;
uniform float uOpacity;
uniform float uLight;   // sun + sky light factor

varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.05, d) * vAlpha * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * uLight, a);
  #include <fog_fragment>
}
