// Fresnel rim light: f = pow(1 - dot(N, V), uRimPower). Additive blending, no depth write.
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uIntensity;

varying vec3 vNormalV;
varying vec3 vViewV;

void main() {
  vec3 n = normalize(vNormalV);
  if (!gl_FrontFacing) n = -n;
  float ndv = clamp(dot(n, normalize(vViewV)), 0.0, 1.0);
  float f = pow(1.0 - ndv, uRimPower);
  gl_FragColor = vec4(uRimColor * f * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
