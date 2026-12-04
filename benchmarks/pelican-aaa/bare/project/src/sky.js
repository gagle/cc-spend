// Day-night cycle: procedural sky dome, sun/moon light with soft shadows, fog and image-based lighting.
import * as THREE from 'three';
import { shader } from './shaders.js';
import { smoothstep } from './noise.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
const ZENITH_DAY = C(0.12, 0.3, 0.72), ZENITH_NIGHT = C(0.006, 0.012, 0.03), ZENITH_DUSK = C(0.1, 0.12, 0.3);
const HORIZON_DAY = C(0.62, 0.75, 0.9), HORIZON_DUSK = C(0.95, 0.52, 0.3), HORIZON_NIGHT = C(0.03, 0.042, 0.075);
const SUN_LOW = C(1.0, 0.42, 0.16), SUN_HIGH = C(1.0, 0.95, 0.88), MOON = C(0.55, 0.65, 0.95);

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.time = 9;
    this.elapsed = 0;

    // Shared uniforms read by the grass, water, dust and rim shaders.
    this.shared = {
      uLightDir: { value: new THREE.Vector3(0, 1, 0) },
      uLightColor: { value: new THREE.Color(1, 1, 1) },
      uAmbient: { value: new THREE.Color(0.3, 0.35, 0.4) },
      uSkyZenith: { value: new THREE.Color() },
      uSkyHorizon: { value: new THREE.Color() },
      uDay: { value: 1 },
      uTime: { value: 0 },
    };

    this.material = new THREE.ShaderMaterial({
      vertexShader: shader('sky.vert.glsl'),
      fragmentShader: shader('sky.frag.glsl'),
      uniforms: {
        uSunDir: { value: new THREE.Vector3() },
        uMoonDir: { value: new THREE.Vector3() },
        uTime: this.shared.uTime,
        uDay: this.shared.uDay,
        uSunset: { value: 0 },
        uZenith: this.shared.uSkyZenith,
        uHorizon: this.shared.uSkyHorizon,
        uSunColor: { value: new THREE.Color() },
        uCloudCover: { value: 0.42 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    const geo = new THREE.SphereGeometry(1, 48, 24);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'sky';
    scene.add(this.mesh);

    // Environment capture scene (sky only) for PBR reflections and ambient.
    this.envScene = new THREE.Scene();
    const envMesh = new THREE.Mesh(geo, this.material);
    envMesh.frustumCulled = false;
    this.envScene.add(envMesh);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvTime = -100;

    this.light = new THREE.DirectionalLight(0xffffff, 3);
    this.light.castShadow = true;
    const cam = this.light.shadow.camera;
    cam.left = -28; cam.right = 28; cam.top = 28; cam.bottom = -28;
    cam.near = 1; cam.far = 220;
    this.light.shadow.bias = -0.0004;
    this.light.shadow.normalBias = 0.035;
    this.light.shadow.radius = 3;
    scene.add(this.light);
    scene.add(this.light.target);

    this.hemi = new THREE.HemisphereLight(0x9fc4ff, 0x3a4a22, 0.35);
    scene.add(this.hemi);

    scene.fog = new THREE.FogExp2(0xbfd1e5, 0.0021);

    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.setTime(this.time);
  }

  setShadowMapSize(size) {
    const s = this.light.shadow;
    if (s.mapSize.x === size) return;
    s.mapSize.set(size, size);
    if (s.map) {
      s.map.dispose();
      s.map = null;
    }
  }

  setTime(hours) {
    this.time = ((hours % 24) + 24) % 24;
    const a = ((this.time - 6) / 24) * Math.PI * 2;
    this.sunDir.set(Math.cos(a) * 0.82, Math.sin(a) * 0.92, 0.38).normalize();
    const m = a + Math.PI + 0.45;
    this.moonDir.set(Math.cos(m) * 0.8, Math.sin(m) * 0.9, -0.3).normalize();
    this.updateColors();
  }

  updateColors() {
    const e = this.sunDir.y;
    const day = smoothstep(-0.14, 0.14, e);
    const sunset = smoothstep(0.38, 0.03, e) * smoothstep(-0.2, -0.01, e);
    const u = this.material.uniforms;
    u.uSunDir.value.copy(this.sunDir);
    u.uMoonDir.value.copy(this.moonDir);
    u.uSunset.value = sunset;
    this.shared.uDay.value = day;

    const zenith = this.shared.uSkyZenith.value.copy(ZENITH_NIGHT).lerp(ZENITH_DAY, day);
    zenith.lerp(ZENITH_DUSK, sunset * 0.4);
    const horizon = this.shared.uSkyHorizon.value.copy(HORIZON_NIGHT).lerp(HORIZON_DAY, day);
    horizon.lerp(HORIZON_DUSK, sunset * 0.75);

    const sunCol = u.uSunColor.value.copy(SUN_LOW).lerp(SUN_HIGH, smoothstep(0.0, 0.45, e));

    // Main light: the sun by day, the moon by night.
    const sunI = 3.4 * smoothstep(-0.04, 0.22, e);
    const moonI = 0.6 * smoothstep(-0.05, 0.2, this.moonDir.y) * (1 - day);
    const useSun = sunI >= moonI;
    const dir = useSun ? this.sunDir : this.moonDir;
    this.shared.uLightDir.value.copy(dir);
    this.light.color.copy(useSun ? sunCol : MOON);
    this.light.intensity = Math.max(sunI, moonI);
    this.light.castShadow = this.light.intensity > 0.02;
    this.shared.uLightColor.value.copy(this.light.color).multiplyScalar(this.light.intensity);

    const amb = this.shared.uAmbient.value.copy(zenith).multiplyScalar(0.5).add(horizon.clone().multiplyScalar(0.5));
    amb.multiplyScalar(0.9).add(new THREE.Color(0.012, 0.015, 0.025));

    this.hemi.color.copy(zenith).lerp(horizon, 0.3);
    this.hemi.groundColor.setRGB(0.16, 0.2, 0.1).multiplyScalar(0.25 + day * 0.75);
    this.hemi.intensity = 0.15 + 0.35 * day;

    this.scene.fog.color.copy(horizon).multiplyScalar(0.92);
    this.scene.fog.density = 0.0019 + sunset * 0.0009 + (1 - day) * 0.0006;
    this.scene.environmentIntensity = 0.25 + 0.75 * day;
  }

  update(dt, focus) {
    this.elapsed += dt;
    this.shared.uTime.value = this.elapsed;
    // The shadow frustum follows the player for high texel density.
    const d = this.shared.uLightDir.value;
    this.light.position.set(focus.x + d.x * 90, focus.y + d.y * 90, focus.z + d.z * 90);
    this.light.target.position.copy(focus);
    // Stabilise the shadow map against shimmering by snapping to texels.
    const texel = 56 / this.light.shadow.mapSize.x;
    this.light.target.position.x = Math.round(this.light.target.position.x / texel) * texel;
    this.light.target.position.z = Math.round(this.light.target.position.z / texel) * texel;
    this.light.position.x = this.light.target.position.x + d.x * 90;
    this.light.position.z = this.light.target.position.z + d.z * 90;

    if (Math.abs(this.time - this.lastEnvTime) > 0.08) this.refreshEnvironment();
  }

  refreshEnvironment() {
    this.lastEnvTime = this.time;
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }

  get dayFactor() {
    return this.shared.uDay.value;
  }

  formatTime() {
    const h = Math.floor(this.time);
    const m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

