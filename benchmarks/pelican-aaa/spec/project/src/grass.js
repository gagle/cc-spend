import * as THREE from 'three';
import { getShader } from './shaders.js';
import { heightAt, TERRAIN_SIZE } from './terrain.js';

// Shader files used by this module (main.js preloads them).
export const GRASS_SHADERS = ['grass.vert.glsl', 'grass.frag.glsl'];

const CHUNK = 80;          // m, instances grouped in square chunks → frustum culling per chunk
const BAND_DECAY = 11;     // m, density falloff away from the road edge
const FAR_SHARE = 0.1;    // share of blades scattered uniformly over the whole area
const EXTENT = 200;        // m, half size of the scatter area (covers the road loop + lake)

/** Seeded PRNG (mulberry32): same scatter on every load. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One tapered blade: 3 segments, 7 vertices, 5 triangles; x ∈ [-0.5, 0.5], y ∈ [0, 1]. */
function bladeGeometry() {
  const geo = new THREE.InstancedBufferGeometry();
  const ys = [0, 0.3, 0.62];
  const ws = [1, 0.82, 0.5];
  const pos = [];
  for (let i = 0; i < 3; i++) pos.push(-0.5 * ws[i], ys[i], 0, 0.5 * ws[i], ys[i], 0);
  pos.push(0, 1, 0);
  const idx = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * ≥ 50,000 wind-animated grass blades in one InstancedBufferGeometry per chunk.
 * Density is highest along the road (where the camera rides) plus a sparse uniform cover.
 */
export function createGrass(count, road) {
  const rand = rng(0x6a55);
  const half = road.width / 2 + 0.5;
  const limit = Math.min(EXTENT, TERRAIN_SIZE / 2 - 4);
  const chunks = new Map();
  let placed = 0, tries = 0;

  while (placed < count && tries < count * 40) {
    tries++;
    const x = (rand() * 2 - 1) * limit, z = (rand() * 2 - 1) * limit;
    const d = road.distanceTo(x, z);
    if (d < half) continue;
    const far = rand() < FAR_SHARE;
    if (!far && rand() > Math.exp(-(d - half) / BAND_DECAY)) continue;
    const y = heightAt(x, z);
    if (y < 0.2) continue; // lake and its wet shore
    if (y > 46 && rand() < 0.85) continue; // thin out on high, rocky ground

    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { offs: [], params: [] }));
    // Shorter blades on the road shoulder, taller in open meadows.
    const tall = 0.35 + 0.55 * Math.min(1, (d - half) / 10);
    const h = (0.25 + rand() * 0.55) * (0.6 + tall);
    c.offs.push(x, y - 0.03, z);
    c.params.push(h, 0.07 + rand() * 0.09, rand() * Math.PI * 2, rand());
    placed++;
  }

  const material = new THREE.ShaderMaterial({
    vertexShader: getShader('grass.vert.glsl'),
    fragmentShader: getShader('grass.frag.glsl'),
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(1, 0) },
      uWindStrength: { value: 1 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uSkyColor: { value: new THREE.Color(0.6, 0.7, 0.9) },
      uGroundColor: { value: new THREE.Color(0.3, 0.28, 0.2) },
      uHemiIntensity: { value: 1 },
      uSunIntensity: { value: 3 },
      uBase: { value: new THREE.Color(0.05, 0.11, 0.02) },
      uTip: { value: new THREE.Color(0.2, 0.36, 0.06) },
      uDry: { value: new THREE.Color(0.34, 0.33, 0.1) },
    }]),
    side: THREE.DoubleSide,
    fog: true,
  });

  const blade = bladeGeometry();
  const mesh = new THREE.Group();
  mesh.name = 'grass';
  const sphere = new THREE.Sphere();
  for (const c of chunks.values()) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = blade.index;
    geo.setAttribute('position', blade.attributes.position);
    const offs = new Float32Array(c.offs);
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offs, 3));
    geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(new Float32Array(c.params), 4));
    geo.instanceCount = offs.length / 3;
    // Bounding sphere of the blade roots, padded by the tallest blade + wind bend.
    sphere.setFromPoints(toPoints(offs));
    sphere.radius += 1.6;
    geo.boundingSphere = sphere.clone();
    const m = new THREE.Mesh(geo, material);
    m.frustumCulled = true;
    m.matrixAutoUpdate = false;
    mesh.add(m);
  }
  mesh.userData.count = placed;

  const u = material.uniforms;
  return {
    mesh,
    count: placed,
    material,
    uniforms: u,
    update(t, windDir) {
      u.uTime.value = t;
      if (windDir) u.uWindDir.value.copy(windDir);
    },
    dispose() {
      for (const m of mesh.children) m.geometry.dispose();
      material.dispose();
    },
  };
}

function toPoints(arr) {
  const pts = [];
  for (let i = 0; i < arr.length; i += 3) pts.push(new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2]));
  return pts;
}
