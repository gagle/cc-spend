// Particle systems: dust kicked up by the wheels (custom point shader) and falling leaves (instanced).
import * as THREE from 'three';
import { shader } from './shaders.js';
import { mulberry32 } from './noise.js';

export class Dust {
  constructor(scene, sky, max = 600) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.velocities = new Float32Array(max * 3);
    this.life = new Float32Array(max).fill(1);
    this.duration = new Float32Array(max).fill(1);
    this.sizes = new Float32Array(max);
    this.seeds = new Float32Array(max);
    this.cursor = 0;
    this.rng = mulberry32(8);
    for (let i = 0; i < max; i++) this.seeds[i] = this.rng();

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1));
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(this.uniforms, {
      uPixelScale: { value: 500 },
      uLightColor: sky.shared.uLightColor,
      uAmbient: sky.shared.uAmbient,
      uDustColor: { value: new THREE.Color(0.62, 0.52, 0.38) },
    });
    const mat = new THREE.ShaderMaterial({
      vertexShader: shader('dust.vert.glsl'),
      fragmentShader: shader('dust.frag.glsl'),
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.name = 'dust';
    scene.add(this.points);
    this.emitAccumulator = 0;
  }

  emit(pos, baseVel, spread) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const r = this.rng;
    this.positions[i * 3] = pos.x + (r() - 0.5) * 0.15;
    this.positions[i * 3 + 1] = pos.y + 0.03;
    this.positions[i * 3 + 2] = pos.z + (r() - 0.5) * 0.15;
    this.velocities[i * 3] = baseVel.x + (r() - 0.5) * spread;
    this.velocities[i * 3 + 1] = 0.25 + r() * 0.6 * spread;
    this.velocities[i * 3 + 2] = baseVel.z + (r() - 0.5) * spread;
    this.life[i] = 0;
    this.duration[i] = 1.2 + r() * 1.6;
    this.sizes[i] = 0.2 + r() * 0.3;
  }

  // rate: particles per second at the contact point.
  update(dt, contact, backVel, rate, camera, viewportHeight) {
    this.emitAccumulator += rate * dt;
    while (this.emitAccumulator >= 1) {
      this.emitAccumulator -= 1;
      this.emit(contact, backVel, 0.6);
    }
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] >= 1) continue;
      const k = i * 3;
      const drag = Math.exp(-2.2 * dt);
      this.velocities[k] *= drag;
      this.velocities[k + 2] *= drag;
      this.velocities[k + 1] = this.velocities[k + 1] * drag + 0.05 * dt;
      this.positions[k] += this.velocities[k] * dt;
      this.positions[k + 1] += this.velocities[k + 1] * dt;
      this.positions[k + 2] += this.velocities[k + 2] * dt;
      this.life[i] = Math.min(1, this.life[i] + dt / this.duration[i]);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLife.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    this.uniforms.uPixelScale.value = viewportHeight * 0.5 * camera.projectionMatrix.elements[5];
  }
}

function leafGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.05);
  s.bezierCurveTo(0.045, -0.02, 0.05, 0.04, 0, 0.08);
  s.bezierCurveTo(-0.05, 0.04, -0.045, -0.02, 0, -0.05);
  const geo = new THREE.ShapeGeometry(s, 6);
  // Slight fold along the midrib.
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.abs(pos.getX(i)) * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export class Leaves {
  constructor(scene, terrain, max = 400) {
    this.terrain = terrain;
    this.max = max;
    this.count = Math.min(220, max);
    this.mesh = new THREE.InstancedMesh(
      leafGeometry(),
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }),
      max,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.name = 'leaves';
    scene.add(this.mesh);
    this.rng = mulberry32(21);
    this.leaves = [];
    const palette = [0xd98c1f, 0xc2491d, 0xe8b830, 0x8a9a2a, 0xa83a1a].map((c) => new THREE.Color(c));
    for (let i = 0; i < max; i++) {
      const leaf = { p: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), phase: 0, fall: 1, rest: 0, scale: 1 };
      this.leaves.push(leaf);
      this.mesh.setColorAt(i, palette[i % palette.length].clone().multiplyScalar(0.8 + this.rng() * 0.4));
    }
    this.mesh.instanceColor.needsUpdate = true;
    this.initialized = false;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
  }

  setCount(n) {
    this.count = Math.min(n, this.max);
    this.mesh.count = this.count;
  }

  spawn(leaf, center, anyHeight) {
    const r = this.rng;
    const a = r() * Math.PI * 2;
    const d = 3 + Math.sqrt(r()) * 32;
    leaf.p.set(center.x + Math.cos(a) * d, 0, center.z + Math.sin(a) * d);
    const ground = this.terrain.heightAt(leaf.p.x, leaf.p.z);
    leaf.p.y = ground + (anyHeight ? r() * 14 : 9 + r() * 7);
    leaf.rot.set(r() * 6.28, r() * 6.28, r() * 6.28);
    leaf.spin.set((r() - 0.5) * 4, (r() - 0.5) * 3, (r() - 0.5) * 4);
    leaf.phase = r() * 10;
    leaf.fall = 0.55 + r() * 0.6;
    leaf.rest = 0;
    leaf.scale = 0.8 + r() * 0.7;
  }

  update(dt, time, center, wind) {
    if (!this.initialized) {
      this.leaves.forEach((l) => this.spawn(l, center, true));
      this.initialized = true;
    }
    for (let i = 0; i < this.count; i++) {
      const l = this.leaves[i];
      const ground = this.terrain.heightAt(l.p.x, l.p.z);
      if (l.rest > 0) {
        l.rest -= dt;
        if (l.rest <= 0) this.spawn(l, center, false);
      } else {
        const sway = Math.sin(time * 1.7 + l.phase);
        l.p.x += (sway * 0.6 + wind * 0.8) * dt;
        l.p.z += (Math.cos(time * 1.3 + l.phase) * 0.5 + wind * 0.6) * dt;
        l.p.y -= l.fall * (0.75 + 0.25 * Math.abs(sway)) * dt;
        l.rot.x += l.spin.x * dt;
        l.rot.y += l.spin.y * dt;
        l.rot.z += l.spin.z * dt * (0.5 + Math.abs(sway));
        if (l.p.y <= ground + 0.02) {
          l.p.y = ground + 0.02;
          l.rot.x = -Math.PI / 2;
          l.rot.z = 0;
          l.rest = 3 + this.rng() * 4;
        }
      }
      const dx = l.p.x - center.x, dz = l.p.z - center.z;
      if (dx * dx + dz * dz > 45 * 45) this.spawn(l, center, true);
      this._q.setFromEuler(l.rot);
      this._s.setScalar(l.scale * 1.6);
      this._m.compose(l.p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
