import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const MAX_SPEED = 12;   // m/s (D8)
const ACCEL_RATE = 4;          // m/s of targetSpeed per second while W/S held
const STEER_RATE = 3.5;        // 1/s, steer approach rate to the held key
const RETURN_RATE = 5;         // 1/s, steer return to 0 when released

// Chase camera: critically damped spring behind and above the bike.
const CHASE_BACK = 4.4, CHASE_UP = 1.9, LOOK_AHEAD = 3.0, LOOK_UP = 0.9;
const SPRING_W = 5.5;          // rad/s natural frequency

const KEYS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
};

function isFormField(el) {
  if (!el || !el.tagName) return false;
  const t = el.tagName;
  return t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA' || el.isContentEditable;
}

/**
 * Keyboard input + chase/orbit camera (D3, D8).
 * input.steer: -1..1, > 0 = turn right (bike convention, F18).
 */
export function createControls(camera, dom) {
  const input = { targetSpeed: 6, steer: 0 };
  const held = new Set();
  const listeners = new Set();

  const orbit = new OrbitControls(camera, dom);
  orbit.enabled = false;
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.minDistance = 1.5;
  orbit.maxDistance = 30;
  orbit.maxPolarAngle = Math.PI * 0.495;
  orbit.enablePan = false;

  const api = {
    input,
    mode: 'chase',
    orbit,
    toggleMode() {
      api.mode = api.mode === 'chase' ? 'orbit' : 'chase';
      orbit.enabled = api.mode === 'orbit';
      if (orbit.enabled) {
        orbit.target.copy(lastBike);
        orbit.update();
      } else {
        snap = true;
      }
      for (const cb of listeners) cb(api.mode);
    },
    onModeChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    update,
  };

  const has = (list) => list.some((k) => held.has(k));

  window.addEventListener('keydown', (e) => {
    if (isFormField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyC' && !e.repeat) { api.toggleMode(); return; }
    if (Object.values(KEYS).some((l) => l.includes(e.code))) {
      held.add(e.code);
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  // Camera state.
  const camVel = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const look = new THREE.Vector3();
  const lookGoal = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const lastBike = new THREE.Vector3();
  const bikePos = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const acc = new THREE.Vector3();
  let snap = true;

  function update(dt, bikeGroup) {
    // Speed target (held keys) and eased steer.
    const dir = (has(KEYS.up) ? 1 : 0) - (has(KEYS.down) ? 1 : 0);
    if (dir) input.targetSpeed = THREE.MathUtils.clamp(input.targetSpeed + dir * ACCEL_RATE * dt, 0, MAX_SPEED);
    const want = (has(KEYS.right) ? 1 : 0) - (has(KEYS.left) ? 1 : 0);
    const rate = want ? STEER_RATE : RETURN_RATE;
    input.steer += (want - input.steer) * (1 - Math.exp(-rate * dt));
    if (Math.abs(input.steer) < 1e-4) input.steer = 0;

    if (!bikeGroup) return;
    bikeGroup.getWorldPosition(bikePos);
    // Heading without lean/pitch: project the bike +Z axis onto the ground plane.
    fwd.set(0, 0, 1).applyQuaternion(bikeGroup.quaternion);
    fwd.y = 0;
    fwd.normalize();

    if (api.mode === 'orbit') {
      // Carry the camera with the bike; user orbits around it.
      delta.subVectors(bikePos, lastBike);
      camera.position.add(delta);
      orbit.target.copy(bikePos).y += LOOK_UP;
      orbit.update();
      lastBike.copy(bikePos);
      return;
    }
    lastBike.copy(bikePos);

    desired.copy(bikePos).addScaledVector(fwd, -CHASE_BACK);
    desired.y += CHASE_UP;
    lookGoal.copy(bikePos).addScaledVector(fwd, LOOK_AHEAD);
    lookGoal.y += LOOK_UP;

    if (snap || dt <= 0) {
      camera.position.copy(desired);
      look.copy(lookGoal);
      camVel.set(0, 0, 0);
      snap = false;
    } else {
      // Semi-implicit Euler on x'' = w²(d - x) - 2w x' (critically damped), sub-stepped.
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        acc.subVectors(desired, camera.position).multiplyScalar(SPRING_W * SPRING_W).addScaledVector(camVel, -2 * SPRING_W);
        camVel.addScaledVector(acc, h);
        camera.position.addScaledVector(camVel, h);
      }
      look.lerp(lookGoal, 1 - Math.exp(-8 * dt));
    }
    camera.lookAt(look);
  }

  return api;
}
