// Bike motion: kinematic bicycle model in world space, pure-pursuit auto-steer along the road,
// player steering override, terrain-following pitch and lean from the turn rate.
import * as THREE from 'three';
import { clamp } from './noise.js';

const WHEELBASE = 1.105;
const G = 9.81;

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Player {
  constructor(terrain) {
    this.terrain = terrain;
    const f = terrain.roadFrame(0);
    this.s = 0;
    this.lane = -1.5; // right-hand lane (positive = left of travel)
    this.position = new THREE.Vector3(f.x + f.nx * this.lane, f.y, f.z + f.nz * this.lane);
    this.heading = f.heading;
    this.speed = 0;
    this.steer = 0;
    this.lean = 0;
    this.pitch = 0;
    this.yawRate = 0;
    this.lateral = this.lane;
    this.distance = 0;
    this.pedaling = false;
    this.offRoad = false;
    this._f = {};
    this._g = {};
  }

  project() {
    // Local search around the previous arc-length.
    const t = this.terrain;
    let best = this.s, bestD = Infinity;
    for (let ds = -6; ds <= 6; ds += 0.5) {
      const f = t.roadFrame(this.s + ds, this._f);
      const d = (f.x - this.position.x) ** 2 + (f.z - this.position.z) ** 2;
      if (d < bestD) { bestD = d; best = this.s + ds; }
    }
    for (let ds = -0.5; ds <= 0.5; ds += 0.05) {
      const f = t.roadFrame(best + ds, this._f);
      const d = (f.x - this.position.x) ** 2 + (f.z - this.position.z) ** 2;
      if (d < bestD) { bestD = d; best = best + ds; }
    }
    const L = t.road.length;
    this.s = ((best % L) + L) % L;
    const f = t.roadFrame(this.s, this._f);
    this.lateral = (this.position.x - f.x) * f.nx + (this.position.z - f.z) * f.nz;
  }

  update(dt, input) {
    // Speed: pedal toward the target, coast/brake when above it, gravity on slopes.
    const target = input.targetSpeed;
    let accel;
    if (this.speed < target - 0.05) accel = 1.6 + (target - this.speed) * 0.4;
    else if (input.braking) accel = -4.5;
    else accel = -0.6 - (this.speed - target) * 0.8;
    accel -= Math.sin(this.pitch) * G * -0.35;
    this.speed = Math.max(0, this.speed + accel * dt);
    if (this.speed > target && target < 0.05 && this.speed < 0.15) this.speed = 0;
    this.pedaling = target > 0.2 && this.speed <= target + 0.3;

    // Steering: player input overrides the pure-pursuit autopilot.
    let steerTarget;
    if (Math.abs(input.steer) > 0.01) {
      steerTarget = (input.steer * 0.3) / (1 + this.speed * 0.14);
      this.lane = clamp(this.lateral, -6, 6);
    } else {
      const look = Math.max(4, this.speed * 1.3);
      const g = this.terrain.roadFrame(this.s + look, this._g);
      const tx = g.x + g.nx * this.lane, tz = g.z + g.nz * this.lane;
      const alpha = angleDiff(Math.atan2(tx - this.position.x, tz - this.position.z), this.heading);
      steerTarget = Math.atan((2 * WHEELBASE * Math.sin(alpha)) / look);
    }
    steerTarget = clamp(steerTarget, -0.5, 0.5);
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 7);

    // Kinematic bicycle model.
    this.yawRate = (this.speed / WHEELBASE) * Math.tan(this.steer);
    this.heading += this.yawRate * dt;
    this.position.x += Math.sin(this.heading) * this.speed * dt;
    this.position.z += Math.cos(this.heading) * this.speed * dt;
    this.distance += this.speed * dt;

    this.project();
    // Soft boundary well outside the road.
    if (Math.abs(this.lateral) > 10) {
      this.lane = Math.sign(this.lateral) * 6;
    }
    this.offRoad = Math.abs(this.lateral) > 3.3;

    // Terrain following.
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const hb = WHEELBASE / 2;
    const hF = this.terrain.heightAt(this.position.x + fx * hb, this.position.z + fz * hb);
    const hR = this.terrain.heightAt(this.position.x - fx * hb, this.position.z - fz * hb);
    const roadY = this.terrain.roadFrame(this.s, this._f).y + 0.06;
    let y = (hF + hR) / 2;
    if (!this.offRoad) y = Math.max(y, roadY);
    this.position.y += (y - this.position.y) * Math.min(1, dt * 20);
    const targetPitch = -Math.atan2(hF - hR, WHEELBASE);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8);

    // Lean into the turn (balance of gravity and centripetal force).
    const leanTarget = clamp(-Math.atan((this.speed * this.yawRate) / G), -0.6, 0.6);
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 5);
  }

  get forward() {
    return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
  }
}
