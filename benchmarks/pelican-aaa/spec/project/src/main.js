import * as THREE from 'three';
import { createRenderer, onResize } from './renderer.js';
import { getQuality, setQuality, onQualityChange } from './quality.js';
import { preloadShaders } from './shaders.js';
import { SKY_SHADERS } from './sky.js';
import { WATER_SHADERS } from './water.js';
import { GRASS_SHADERS } from './grass.js';
import { createWorld } from './world.js';
import { createBicycle } from './bicycle.js';
import { createPelican, PELICAN_SHADERS } from './pelican.js';
import { WHEEL_RADIUS, CRANK_RATIO, MAX_STEER } from './bicycle.js';
import { createControls, MAX_SPEED } from './controls.js';
import { createHUD } from './hud.js';
import { createAudio } from './audio.js';
import { createPost } from './postprocessing.js';
import { createDust, createLeaves, PARTICLE_SHADERS } from './particles.js';

const SHADERS = [...SKY_SHADERS, ...WATER_SHADERS, ...GRASS_SHADERS, ...PELICAN_SHADERS, ...PARTICLE_SHADERS];
const START_HOURS = 16.5; // golden hour
const MAX_OFFSET = 1.5;   // m, lateral offset from the road centre (D8)
const MAX_LEAN = 0.25;    // rad (D8)
const WHEELBASE = 1.0;    // m (F17)
const ROAD_LIFT = 0.06;   // road ribbon above the centre curve (F18)

async function boot() {
  const quality = getQuality();
  const canvas = document.getElementById('scene');
  const renderer = createRenderer(canvas, quality.pixelRatio);
  await preloadShaders(SHADERS);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2500);
  onResize((w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); });

  const world = createWorld(scene, renderer, quality);

  const post = createPost(renderer, scene, camera, quality, { gbufferHidden: () => [...world.water.hidden, world.sky.mesh] });
  onResize((w, h) => post.setSize(w, h));
  onQualityChange((q) => {
    renderer.setPixelRatio(q.pixelRatio);
    world.setQuality(q);
    post.rebuild(q);
  });
  // Perf (T07): static world meshes skip per-frame matrix recompute.
  for (const o of [world.terrain, world.roadMesh, world.water.mesh]) {
    if (!o) continue;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  }
  const dust = createDust(scene);
  const leaves = createLeaves(scene, () => world.trees);

  window.__pelican = { renderer, scene, camera, world, post, dust, leaves };

  const bike = createBicycle();
  scene.add(bike.group);
  window.__pelican.bike = bike;
  // Perf (T07): tiny parts and additive overlays do not cast shadows (shadow pass draw calls).
  let casters = 0;
  const trimShadows = (root) => root.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const sc = o.getWorldScale(new THREE.Vector3());
    const r = o.geometry.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z);
    if (o.material.blending === THREE.AdditiveBlending || o.material.transparent || (!o.isInstancedMesh && r < 0.035)) o.castShadow = false;
    else casters++;
  });
  let bikeTris = 0;
  bike.group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    bikeTris += n * (o.isInstancedMesh ? o.count : 1);
  });
  console.log(`bike triangles ${bikeTris}`);

  const pelican = createPelican(bike);
  bike.group.add(pelican.group);
  window.__pelican.pelican = pelican;
  bike.group.updateMatrixWorld(true);
  trimShadows(bike.group);
  console.log(`bike+pelican shadow casters ${casters}`);
  let pelicanTris = 0;
  pelican.group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
    pelicanTris += n * (o.isInstancedMesh ? o.count : 1);
  });
  console.log(`pelican triangles ${pelicanTris}`);

  // ---- Ride state (D8) ----
  const road = world.road;
  const state = { s: 0, offset: 0, speed: 6, targetSpeed: 6, steer: 0, distance: 0, hours: START_HOURS };
  const controls = createControls(camera, renderer.domElement);
  controls.input.targetSpeed = state.targetSpeed;
  const audio = createAudio();
  const hud = createHUD({
    onSpeed: (v) => { controls.input.targetSpeed = v; },
    onTime: (h) => { state.hours = h; },
    onQuality: (name) => setQuality(name),
    onMute: (m) => audio.setMuted(m),
  }, { maxSpeed: MAX_SPEED, hours: state.hours });
  onQualityChange((q) => hud.setQuality(q.name));
  // Autoplay policy (D11): audio starts on the first user gesture only.
  const startAudio = () => audio.start();
  window.addEventListener('keydown', startAudio, { once: true });
  window.addEventListener('pointerdown', startAudio, { once: true });
  Object.assign(window.__pelican, { state, controls, hud, audio }); // rolling start at 6 m/s

  // `?qaswitch`: 3 runtime preset switches, log renderer.info.memory before/after (leak check).
  const QA_SWITCH = new URLSearchParams(location.search).has('qaswitch');
  function qaSwitch() {
    const mem = () => `geometries ${renderer.info.memory.geometries} textures ${renderer.info.memory.textures}`;
    const start = getQuality().name;
    const before = mem();
    for (const n of ['low', 'high', start]) {
      setQuality(n);
      world.update(0, { hours: state.hours, bikePos, camera, time: 0 });
      post.render(0, bikePos);
    }
    console.log(`qa memory before ${before} | after 3 switches ${mem()} (${start}→low→high→${start})`);
  }

  const yawOf = (t) => Math.atan2(t.x, t.z);
  const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const bikePos = new THREE.Vector3();
  let lean = 0;

  const clock = new THREE.Clock();
  // Frame totals include the water reflection pass (info reset once per frame).
  renderer.info.autoReset = false;
  let frame = 0;
  renderer.setAnimationLoop(() => {
    renderer.info.reset();
    const dt = Math.min(clock.getDelta(), 0.1);
    const t = clock.elapsedTime;

    // Input values come from the previous controls.update (one frame lag).
    hud.setSpeed(controls.input.targetSpeed);
    state.targetSpeed = controls.input.targetSpeed;
    state.steer = controls.input.steer;
    state.speed += (state.targetSpeed - state.speed) * (1 - Math.exp(-dt * (state.targetSpeed > state.speed ? 0.9 : 0.6)));
    if (Math.abs(state.speed - state.targetSpeed) < 1e-3) state.speed = state.targetSpeed;

    // Lateral drift from steer input, held inside the lane band.
    const latV = state.steer * Math.min(state.speed, 6) * 0.35;
    state.offset = THREE.MathUtils.clamp(state.offset + latV * dt, -MAX_OFFSET, MAX_OFFSET);
    const ds = state.speed * dt;
    state.s = (state.s + ds) % road.length;
    state.distance += ds;

    // Pose: road frame + offset; yaw from tangent + drift heading; pitch from slope; lean from turn.
    const { pos, tangent, normal } = road.sample(state.s);
    const ahead = road.sample(state.s + 1.5).tangent;
    const curv = wrapPi(yawOf(ahead) - yawOf(tangent)) / 1.5; // rad/m, > 0 = turning left (toward +X)
    const drift = state.speed > 0.2 ? Math.atan2(latV, state.speed) : 0;
    bikePos.copy(pos).addScaledVector(normal, state.offset);
    bikePos.y = pos.y + ROAD_LIFT;
    // Bars: follow road curvature + input; normalized for bike.update (> 0 = right).
    const barAngle = -Math.atan(WHEELBASE * curv) + state.steer * 0.12;
    const barSteer = THREE.MathUtils.clamp(barAngle / MAX_STEER, -1, 1);
    // Lean ∝ v²·κ (balance), plus a small input lean; ≤ MAX_LEAN.
    const leanGoal = THREE.MathUtils.clamp(-state.speed * state.speed * curv / 9.81 * 0.8 + state.steer * 0.1 * Math.min(1, state.speed / 4), -MAX_LEAN, MAX_LEAN);
    lean += (leanGoal - lean) * (1 - Math.exp(-dt * 4));
    bike.group.position.copy(bikePos);
    bike.group.rotation.set(-Math.asin(THREE.MathUtils.clamp(tangent.y, -1, 1)), yawOf(tangent) - drift, lean, 'YXZ');

    bike.update(dt, { speed: state.speed, steer: barSteer });
    pelican.update(dt, { speed: state.speed, steer: THREE.MathUtils.clamp(barSteer * 0.6 + lean / MAX_LEAN * 0.6, -1, 1), time: t });
    controls.update(dt, bike.group); // keys → input; camera follows the posed bike

    world.update(dt, { hours: state.hours, bikePos, camera, time: t });
    dust.update(dt, { bike: bike.group, speed: state.speed, camera, sky: world.sky, renderer });
    leaves.update(dt, { camera, wind: world.wind });
    post.render(dt, bikePos);

    const cadence = state.speed / WHEEL_RADIUS / CRANK_RATIO / (Math.PI * 2);
    audio.update({ speed: state.speed, cadence, coasting: state.targetSpeed < state.speed - 0.05 });
    hud.update({ speed: state.speed, distance: state.distance }); // HUD measures FPS itself

    if (++frame === 5) {
      const r = renderer.info.render;
      console.log(`frame stats quality ${getQuality().name} post ${post.enabled} calls ${r.calls} triangles ${r.triangles}`);
      if (QA_SWITCH) qaSwitch();
    }
  });
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('hud').textContent = 'Error: ' + err.message;
});
