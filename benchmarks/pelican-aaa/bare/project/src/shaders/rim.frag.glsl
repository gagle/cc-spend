// Additive fresnel rim light; stronger when the main light is behind the subject.
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uRimStrength;
uniform vec3 uLightDir;

varying vec3 vNormalW;
varying vec3 vViewW;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(vViewW);
  float ndv = abs(dot(N, V));
  float fres = pow(1.0 - ndv, uRimPower);
  float back = 0.45 + 0.55 * max(dot(-V, normalize(uLightDir)), 0.0);
  // Favour silhouettes that face the light.
  float facing = 0.6 + 0.4 * max(dot(N, normalize(uLightDir)), 0.0);
  vec3 col = uRimColor * fres * uRimStrength * back * facing;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
