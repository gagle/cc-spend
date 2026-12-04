import * as THREE from 'three';
import { getShader } from './shaders.js';

// Shader files used by this module (main.js preloads them).
export const SKY_SHADERS = ['sky.vert.glsl', 'sky.frag.glsl'];

const SKY_RADIUS = 900;

// Palette (linear RGB, scene-referred: ACES tone mapping compresses it).
const C = (r, g, b) => new THREE.Color().setRGB(r, g, b);
const ZENITH = { day: C(0.1, 0.3, 0.85), twilight: C(0.05, 0.08, 0.22), night: C(0.002, 0.005, 0.016) };
const HORIZON = { day: C(0.6, 0.76, 0.95), twilight: C(0.32, 0.28, 0.38), night: C(0.012, 0.02, 0.04) };
const SUNSET = C(1.0, 0.4, 0.12);
const SUN_LOW = C(1.0, 0.5, 0.25), SUN_HIGH = C(1.0, 0.96, 0.9);
const HEMI_SKY = { day: C(0.62, 0.75, 1.0), night: C(0.18, 0.24, 0.45) };
const HEMI_GROUND = { day: C(0.32, 0.28, 0.2), night: C(0.02, 0.02, 0.03) };

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Procedural sky dome + sun/moon/hemisphere lights + fog colour.
 * update(hours): 06:00 sunrise, 12:00 noon, 18:00 sunset.
 */
export function createSky(scene) {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uTime: { value: 0 },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunTint: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uNight: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: getShader('sky.vert.glsl'),
    fragmentShader: getShader('sky.frag.glsl'),
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 48, 24), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  scene.add(mesh);

  const sunLight = new THREE.DirectionalLight(0xffffff, 3);
  sunLight.name = 'sun';
  sunLight.castShadow = true;
  scene.add(sunLight, sunLight.target);

  const moonLight = new THREE.DirectionalLight(0x8899ff, 0);
  moonLight.name = 'moon';
  scene.add(moonLight, moonLight.target);

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
  scene.add(hemiLight);

  if (!scene.fog) scene.fog = new THREE.Fog(0xffffff, 140, 650);

  const sunDir = uniforms.uSunDir.value;
  const moonDir = uniforms.uMoonDir.value;
  const horizon = uniforms.uHorizon.value;
  const tmp = new THREE.Color();

  const sky = {
    mesh,
    uniforms,
    sunDir,
    moonDir,
    sunLight,
    moonLight,
    hemiLight,
    exposure: 1,
    hours: 12,
    get isNight() { return sunDir.y < -0.05; },

    update(hours) {
      sky.hours = ((hours % 24) + 24) % 24;
      const a = ((sky.hours - 6) / 12) * Math.PI; // 0 at sunrise, π at sunset
      sunDir.set(Math.cos(a), Math.sin(a) * 0.92, -0.38).normalize();
      // Moon roughly opposite the sun on a lower arc (stays in view more often).
      moonDir.set(-sunDir.x + 0.08, -sunDir.y * 0.55, -sunDir.z + 0.3).normalize();

      const s = sunDir.y;
      const day = smoothstep(-0.04, 0.3, s);
      const twilight = smoothstep(-0.28, 0.0, s);
      const dusk = clamp01(1 - Math.abs(s - 0.03) / 0.2);
      const night = 1 - smoothstep(-0.2, -0.02, s);
      uniforms.uNight.value = night;

      uniforms.uZenith.value.copy(ZENITH.night).lerp(ZENITH.twilight, twilight).lerp(ZENITH.day, day);
      horizon.copy(HORIZON.night).lerp(HORIZON.twilight, twilight).lerp(HORIZON.day, day);
      horizon.lerp(tmp.copy(SUNSET).multiplyScalar(0.8), dusk * 0.55);
      uniforms.uSunTint.value.copy(SUNSET).multiplyScalar(dusk * 0.9);
      uniforms.uSunColor.value.copy(SUN_LOW).lerp(SUN_HIGH, smoothstep(0.0, 0.45, s));

      sunLight.color.copy(uniforms.uSunColor.value);
      sunLight.intensity = 3.2 * smoothstep(-0.03, 0.2, s);
      moonLight.intensity = 0.9 * smoothstep(-0.05, 0.25, moonDir.y) * night;
      hemiLight.color.copy(HEMI_SKY.night).lerp(HEMI_SKY.day, day);
      hemiLight.groundColor.copy(HEMI_GROUND.night).lerp(HEMI_GROUND.day, day);
      hemiLight.intensity = 0.25 + 0.75 * day;

      if (scene.fog) scene.fog.color.copy(horizon);
      // Brighter exposure at night keeps the moonlit scene readable.
      sky.exposure = 1.0 + 0.7 * night;
      return sky;
    },
  };
  sky.update(12);
  return sky;
}
