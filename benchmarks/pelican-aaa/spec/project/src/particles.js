import * as THREE from 'three';
import { getShader } from './shaders.js';
import { heightAt } from './terrain.js';

export const PARTICLE_SHADERS = ['dust.vert.glsl', 'dust.frag.glsl'];

const DUST_MAX = 400;
const ROAD_DUST = new THREE.Color('#9a8c78');

/**
 * Wheel dust: Points pool with its own ShaderMaterial (dust.*.glsl).
 * update(dt, { bike: Object3D (bike group), speed, camera, sky, renderer })
 */
export function createDust(scene) {
  const pos = new Float32Array(DUST_MAX * 3);
  const age = new Float32Array(DUST_MAX).fill(2);
  const size = new Float32Array(DUST_MAX);
  const vel = new Float32Array(DUST_MAX * 3);
  const life = new Float32Array(DUST_MAX).fill(1);
  const g = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aAge = new THREE.BufferAttribute(age, 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', aPos);
  g.setAttribute('aAge', aAge);
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));

  const material = new THREE.ShaderMaterial({
    vertexShader: getShader('dust.vert.glsl'),
    fragmentShader: getShader('dust.frag.glsl'),
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uColor: { value: ROAD_DUST.clone() },
      uOpacity: { value: 0.55 },
      uLight: { value: 1 },
      uScale: { value: 360 },
      uFocal: { value: 1 },
    }]),
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  const points = new THREE.Points(g, material);
  points.name = 'dust';
  points.frustumCulled = false;
  scene.add(points);

  let next = 0, carry = 0;
  const p = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3();
  const drawSize = new THREE.Vector2();

  function emit(at, speed) {
    const i = next;
    next = (next + 1) % DUST_MAX;
    pos[i * 3] = at.x + side.x * (Math.random() - 0.5) * 0.08;
    pos[i * 3 + 1] = at.y + 0.02;
    pos[i * 3 + 2] = at.z + side.z * (Math.random() - 0.5) * 0.08;
    // Thrown back and up by the tyre, spread sideways.
    const back = -(0.12 + 0.12 * Math.random()) * speed;
    const lat = (Math.random() - 0.5) * (0.4 + 0.05 * speed);
    vel[i * 3] = fwd.x * back + side.x * lat;
    vel[i * 3 + 1] = 0.25 + Math.random() * (0.3 + 0.04 * speed);
    vel[i * 3 + 2] = fwd.z * back + side.z * lat;
    age[i] = 0;
    life[i] = 1.1 + Math.random() * 1.2;
    size[i] = 0.07 + Math.random() * 0.08;
  }

  function update(dt, { bike, speed = 0, camera, sky, renderer } = {}) {
    if (renderer) {
      renderer.getDrawingBufferSize(drawSize);
      material.uniforms.uScale.value = drawSize.y * 0.5;
    }
    if (camera) material.uniforms.uFocal.value = camera.projectionMatrix.elements[5];
    if (sky) {
      const l = 0.25 + 0.55 * Math.min(1, sky.sunLight.intensity / 3) + 0.35 * Math.min(1, sky.hemiLight.intensity);
      material.uniforms.uLight.value = l;
    }
    // Emission ∝ speed at both tyre contacts (rear stronger).
    if (bike && speed > 0.5) {
      fwd.set(0, 0, 1).applyQuaternion(bike.quaternion);
      side.set(1, 0, 0).applyQuaternion(bike.quaternion);
      carry += dt * speed * 9;
      while (carry >= 1) {
        carry -= 1;
        const rear = Math.random() < 0.65;
        emit(bike.localToWorld(p.set(0, 0, rear ? -0.5 : 0.5)), speed);
      }
    }
    // Drift: drag, light gravity, a little buoyant spread.
    const drag = Math.exp(-dt * 1.8);
    for (let i = 0; i < DUST_MAX; i++) {
      if (age[i] > 1) continue;
      age[i] += dt / life[i];
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag;
      vel[i * 3 + 1] = vel[i * 3 + 1] * drag - 0.35 * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    aPos.needsUpdate = true;
    aAge.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }

  return { points, update, dispose() { scene.remove(points); g.dispose(); material.dispose(); } };
}

// ---------------------------------------------------------------------------
// Falling leaves
// ---------------------------------------------------------------------------
const LEAF_MAX = 220;
const LEAF_RANGE = 45; // m around the camera

function leafGeometry() {
  // Small curved quad: bent along its length and cupped across.
  const g = new THREE.PlaneGeometry(0.06, 0.09, 2, 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, 0.12 * (y / 0.045) ** 2 * 0.02 + 0.25 * (x / 0.03) ** 2 * 0.01);
    p.setX(i, x * (1 - 0.35 * Math.abs(y / 0.045)));
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Leaves fall from tree canopies near the camera, flutter, rest on the ground, recycle.
 * trees: tree Group (leafClumps) or () => Group (trees are rebuilt on quality change).
 */
export function createLeaves(scene, trees) {
  const getTrees = typeof trees === 'function' ? trees : () => trees;
  const geo = leafGeometry();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, LEAF_MAX);
  mesh.name = 'leaves';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const palette = ['#c8a23a', '#d07a2a', '#9c4a1e', '#7f8f2e', '#b8862b'].map((c) => new THREE.Color(c));
  const L = [];
  for (let i = 0; i < LEAF_MAX; i++) {
    mesh.setColorAt(i, palette[i % palette.length]);
    L.push({ state: 'idle', wait: Math.random() * 6, p: new THREE.Vector3(), fall: 0, sway: 0, swayW: 0, phase: 0,
      dir: new THREE.Vector2(), spin: new THREE.Vector3(), rot: new THREE.Euler(), rest: 0, ground: 0 });
  }
  scene.add(mesh);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
  const tp = new THREE.Vector3();
  let time = 0;

  function spawn(l, cam) {
    const clumps = getTrees()?.leafClumps;
    if (!clumps || !clumps.length || !cam) return false;
    for (let k = 0; k < 10; k++) {
      const c = clumps[(Math.random() * clumps.length) | 0];
      if (c.distanceToSquared(cam) > LEAF_RANGE * LEAF_RANGE) continue;
      l.p.set(c.x + (Math.random() - 0.5) * 2.2, c.y - 0.4 - Math.random() * 0.8, c.z + (Math.random() - 0.5) * 2.2);
      l.ground = heightAt(l.p.x, l.p.z) + 0.01;
      if (l.p.y <= l.ground + 0.5) return false;
      l.fall = 0.45 + Math.random() * 0.45;
      l.sway = 0.25 + Math.random() * 0.4;
      l.swayW = 1.6 + Math.random() * 1.8;
      l.phase = Math.random() * Math.PI * 2;
      const a = Math.random() * Math.PI * 2;
      l.dir.set(Math.cos(a), Math.sin(a));
      l.spin.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 5);
      l.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      l.state = 'fall';
      return true;
    }
    return false;
  }

  function update(dt, { camera, wind } = {}) {
    time += dt;
    const cam = camera ? camera.position : null;
    const wx = wind ? wind.x * 0.35 : 0, wz = wind ? wind.y * 0.35 : 0;
    for (let i = 0; i < LEAF_MAX; i++) {
      const l = L[i];
      if (l.state === 'idle') {
        l.wait -= dt;
        if (l.wait > 0 || !spawn(l, cam)) {
          if (l.wait <= 0) l.wait = 0.5 + Math.random() * 2;
          mesh.setMatrixAt(i, m.compose(zero, q.identity(), zero));
          continue;
        }
      }
      if (l.state === 'fall') {
        const sw = Math.sin(time * l.swayW + l.phase);
        // Flutter: lateral sway, faster sink at the sway turns, slow spin.
        l.p.x += (l.dir.x * sw * l.sway * l.swayW * 0.5 + wx) * dt;
        l.p.z += (l.dir.y * sw * l.sway * l.swayW * 0.5 + wz) * dt;
        l.p.y -= l.fall * (0.6 + 0.8 * Math.abs(sw)) * dt;
        l.rot.x += l.spin.x * dt + sw * 0.8 * dt;
        l.rot.y += l.spin.y * dt;
        l.rot.z += l.spin.z * dt;
        if (l.p.y <= l.ground) {
          l.p.y = l.ground;
          l.rot.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.3, l.rot.y, 0);
          l.state = 'rest';
          l.rest = 3 + Math.random() * 4;
        }
        if (cam && l.p.distanceToSquared(cam) > (LEAF_RANGE * 1.6) ** 2) { l.state = 'idle'; l.wait = 0; }
      } else if (l.state === 'rest') {
        l.rest -= dt;
        if (l.rest <= 0) { l.state = 'idle'; l.wait = Math.random() * 2; }
      }
      const sc = l.state === 'rest' ? Math.min(1, l.rest * 2) : 1; // shrink away at the end of rest
      mesh.setMatrixAt(i, m.compose(tp.copy(l.p), q.setFromEuler(l.rot), s1.setScalar(sc)));
      s1.set(1, 1, 1);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh, update, dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); mesh.dispose(); } };
}
