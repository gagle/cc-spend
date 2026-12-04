// Soft dust sprite lit by the ambient and the main light.
uniform vec3 uLightColor;
uniform vec3 uAmbient;
uniform vec3 uDustColor;

varying float vLife;
varying float vSeed;

#include <fog_pars_fragment>

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float puff = exp(-r2 * 3.0) * (1.0 - r2);
  float fade = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
  vec3 col = uDustColor * (uAmbient + uLightColor * 0.25);
  gl_FragColor = vec4(col, puff * fade * 0.3);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
