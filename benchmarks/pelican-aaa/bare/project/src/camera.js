// Camera rig: smoothed chase camera and a free orbit camera (mouse rotate, wheel zoom) that follows the bike.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class CameraRig {
  constructor(camera, domElement, terrain) {
    this.camera = camera;
    this.terrain = terrain;
    this.mode = 'chase';
    this.orbit = new OrbitControls(camera, domElement);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 1.5;
    this.orbit.maxDistance = 80;
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.enablePan = false;
    this.focus = new THREE.Vector3();
    this.lastFocus = new THREE.Vector3();
    this.chasePos = null;
    this.lookTarget = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
  }

  toggle() {
    this.mode = this.mode === 'chase' ? 'orbit' : 'chase';
    if (this.mode === 'orbit') {
      this.orbit.target.copy(this.focus);
      this.orbit.enabled = true;
      this.orbit.update();
    } else {
      this.orbit.enabled = false;
      this.chasePos = this.camera.position.clone();
    }
    return this.mode;
  }

  update(dt, player) {
    const fwd = player.forward;
    this.focus.copy(player.position).y += 1.15;
    const cam = this.camera;

    if (this.mode === 'chase') {
      const speedK = Math.min(1, player.speed / 10);
      const back = 3.6 + speedK * 1.2;
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x); // left
      const desired = this._tmp.copy(player.position)
        .addScaledVector(fwd, -back)
        .addScaledVector(side, player.steer * 0.8 + 0.35);
      desired.y += 1.75 + speedK * 0.25;
      const ground = this.terrain.heightAt(desired.x, desired.z) + 0.6;
      if (desired.y < ground) desired.y = ground;
      if (!this.chasePos) this.chasePos = desired.clone();
      this.chasePos.lerp(desired, 1 - Math.exp(-dt * 4.5));
      cam.position.copy(this.chasePos);
      const look = this.focus.clone().addScaledVector(fwd, 1.8);
      look.y -= 0.15;
      this.lookTarget.lerp(look, 1 - Math.exp(-dt * 8));
      if (this.lookTarget.lengthSq() === 0) this.lookTarget.copy(look);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.lookTarget);
      // Subtle roll into turns and speed-dependent field of view.
      cam.rotateZ(player.lean * 0.12);
      const fov = 55 + speedK * 8;
      if (Math.abs(cam.fov - fov) > 0.05) {
        cam.fov += (fov - cam.fov) * Math.min(1, dt * 2);
        cam.updateProjectionMatrix();
      }
    } else {
      const delta = this._tmp.subVectors(this.focus, this.lastFocus);
      cam.position.add(delta);
      this.orbit.target.copy(this.focus);
      this.orbit.update();
      const ground = this.terrain.heightAt(cam.position.x, cam.position.z) + 0.4;
      if (cam.position.y < ground) cam.position.y = ground;
    }
    this.lastFocus.copy(this.focus);
  }
}
