// Trees with level of detail: three instanced tiers per species, re-bucketed by camera distance.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, createSimplex2D, smoothstep } from './noise.js';
import { ROAD_HALF_WIDTH } from './terrain.js';

const _c = new THREE.Color();

function prep(geo, color, jitter, rng, shade) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  const pos = g.attributes.position;
  for (let i = 0; i < n; i++) {
    const k = 1 - jitter + rng() * jitter * 2;
    const s = shade ? shade(pos.getX(i), pos.getY(i), pos.getZ(i)) : 1;
    _c.copy(color).multiplyScalar(k * s);
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Displaced foliage blob with soft, spherical normals.
function foliageBlob(radius, detail, center, noise, rng, amount = 0.28) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const nrm = new THREE.Vector3();
  const off = rng() * 100;
  for (let i = 0; i < pos.count; i++) {
    nrm.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const d = 1 + noise(nrm.x * 2.2 + off, nrm.z * 2.2 + nrm.y * 1.7) * amount;
    pos.setXYZ(i, nrm.x * radius * d, nrm.y * radius * d * 0.85, nrm.z * radius * d);
  }
  geo.translate(center.x, center.y, center.z);
  geo.computeVertexNormals();
  // Blend toward the radial normal for a soft canopy look.
  const nAttr = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    nrm.set(pos.getX(i) - center.x, pos.getY(i) - center.y, pos.getZ(i) - center.z).normalize();
    const nx = nAttr.getX(i) * 0.15 + nrm.x * 0.85, ny = nAttr.getY(i) * 0.15 + nrm.y * 0.85, nz = nAttr.getZ(i) * 0.15 + nrm.z * 0.85;
    const l = Math.hypot(nx, ny, nz);
    nAttr.setXYZ(i, nx / l, ny / l, nz / l);
  }
  return geo;
}

function branch(from, to, r0, r1, seg) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  geo.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(q);
  geo.translate(from.x, from.y, from.z);
  return geo;
}

function buildOak(tier, seed) {
  const rng = mulberry32(seed);
  const noise = createSimplex2D(seed);
  const bark = new THREE.Color(0x4a3626);
  const leaf = new THREE.Color(0x3d6b22);
  const leaf2 = new THREE.Color(0x5a8a2c);
  const parts = [];
  const seg = [10, 6, 4][tier];
  const trunk = new THREE.CylinderGeometry(0.2, 0.34, 3.4, seg, tier === 0 ? 4 : 1);
  trunk.translate(0, 1.7, 0);
  parts.push(prep(trunk, bark, 0.12, rng));
  if (tier === 0) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rng();
      const from = new THREE.Vector3(0, 2.4 + rng() * 0.8, 0);
      const to = new THREE.Vector3(Math.cos(a) * 1.6, 4.0 + rng() * 0.8, Math.sin(a) * 1.6);
      parts.push(prep(branch(from, to, 0.12, 0.05, 6), bark, 0.1, rng));
    }
  }
  const clumps = [7, 3, 1][tier];
  const detail = [2, 1, 1][tier];
  for (let i = 0; i < clumps; i++) {
    const a = (i / clumps) * Math.PI * 2 + rng() * 0.5;
    const r = clumps === 1 ? 0 : 1.2 + rng() * 0.6;
    const c = new THREE.Vector3(Math.cos(a) * r, 4.6 + rng() * 1.2 + (clumps === 1 ? 0.3 : 0), Math.sin(a) * r);
    const size = clumps === 1 ? 2.8 : clumps === 3 ? 2.1 : 1.45 + rng() * 0.5;
    const blob = foliageBlob(size, detail, c, noise, rng);
    const col = leaf.clone().lerp(leaf2, rng());
    parts.push(prep(blob, col, 0.14, rng, (x, y) => 0.55 + 0.45 * smoothstep(3.0, 7.0, y)));
  }
  if (tier === 0) {
    const top = foliageBlob(1.6, 2, new THREE.Vector3(0, 6.3, 0), noise, rng);
    parts.push(prep(top, leaf2, 0.14, rng, (x, y) => 0.6 + 0.4 * smoothstep(3.0, 7.5, y)));
  }
  const geo = mergeGeometries(parts);
  geo.computeBoundingSphere();
  return geo;
}

function buildPine(tier, seed) {
  const rng = mulberry32(seed);
  const bark = new THREE.Color(0x3b2a1e);
  const needle = new THREE.Color(0x1f4a2a);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12, 0.3, 2.6, [8, 5, 4][tier], 1);
  trunk.translate(0, 1.3, 0);
  parts.push(prep(trunk, bark, 0.1, rng));
  const layers = [6, 3, 1][tier];
  const radial = [14, 8, 6][tier];
  for (let i = 0; i < layers; i++) {
    const f = layers === 1 ? 0 : i / (layers - 1);
    const r = layers === 1 ? 2.2 : 2.5 - f * 1.8;
    const h = layers === 1 ? 7.5 : 3.2 - f * 1.0;
    const cone = new THREE.ConeGeometry(r, h, radial, tier === 0 ? 3 : 1, true);
    if (tier === 0) {
      const pos = cone.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        if (y < -h / 2 + 0.01) {
          const x = pos.getX(v), z = pos.getZ(v);
          const ang = Math.atan2(z, x);
          const jag = 1 + 0.12 * Math.sin(ang * 7 + i) + (rng() - 0.5) * 0.1;
          pos.setXYZ(v, x * jag, y - 0.25 * (rng() + 0.5), z * jag);
        }
      }
      cone.computeVertexNormals();
    }
    const y0 = layers === 1 ? 1.5 + h / 2 : 1.8 + f * 4.6 + h / 2;
    cone.translate(0, y0, 0);
    parts.push(prep(cone, needle, 0.12, rng, (x, y) => 0.6 + 0.4 * smoothstep(1.5, 8.0, y)));
  }
  const geo = mergeGeometries(parts);
  geo.computeBoundingSphere();
  return geo;
}

export class Trees {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
    this.instances = [];
    this.scatter();
    this.near = 70;
    this.mid = 170;

    const builders = [buildOak, buildPine];
    this.meshes = builders.map((build, species) =>
      [0, 1, 2].map((tier) => {
        const count = this.instances.filter((t) => t.species === species).length;
        const mesh = new THREE.InstancedMesh(build(tier, 17 + species), this.material, Math.max(count, 1));
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = tier === 0;
        mesh.receiveShadow = tier < 2;
        mesh.name = `tree-${species}-lod${tier}`;
        scene.add(mesh);
        return mesh;
      }),
    );
    this.lastCam = new THREE.Vector3(1e9, 0, 0);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this.stats = [0, 0, 0];
  }

  scatter() {
    const t = this.terrain;
    const rng = mulberry32(42);
    const forest = createSimplex2D(77);
    const target = 1100;
    let tries = 0;
    const nrm = new THREE.Vector3();
    while (this.instances.length < target && tries < 60000) {
      tries++;
      const x = (rng() - 0.5) * t.size * 0.92;
      const z = (rng() - 0.5) * t.size * 0.92;
      const density = forest(x * 0.008, z * 0.008) * 0.5 + 0.5;
      if (rng() > density * density * 1.4 + 0.04) continue;
      if (t.roadDistanceAt(x, z) < ROAD_HALF_WIDTH + 4.5) continue;
      const h = t.heightAt(x, z);
      if (h < 1.4 || h > 52) continue;
      t.normalAt(x, z, nrm);
      if (nrm.y < 0.8) continue;
      const species = h > 18 || rng() < 0.35 ? 1 : 0;
      this.instances.push({
        x, y: h - 0.15, z,
        rot: rng() * Math.PI * 2,
        scale: 0.75 + rng() * 0.6,
        species,
      });
    }
  }

  setDistances(near, mid) {
    this.near = near;
    this.mid = mid;
    this.lastCam.set(1e9, 0, 0);
  }

  update(camera) {
    const cp = camera.position;
    if (cp.distanceToSquared(this.lastCam) < 4) return;
    this.lastCam.copy(cp);
    const near2 = this.near * this.near, mid2 = this.mid * this.mid;
    const counts = [[0, 0, 0], [0, 0, 0]];
    const up = new THREE.Vector3(0, 1, 0);
    for (const tr of this.instances) {
      const dx = tr.x - cp.x, dz = tr.z - cp.z;
      const d2 = dx * dx + dz * dz;
      const tier = d2 < near2 ? 0 : d2 < mid2 ? 1 : 2;
      const mesh = this.meshes[tr.species][tier];
      this._q.setFromAxisAngle(up, tr.rot);
      this._s.setScalar(tr.scale);
      this._p.set(tr.x, tr.y, tr.z);
      this._m.compose(this._p, this._q, this._s);
      mesh.setMatrixAt(counts[tr.species][tier]++, this._m);
    }
    for (let s = 0; s < 2; s++) {
      for (let tier = 0; tier < 3; tier++) {
        const mesh = this.meshes[s][tier];
        mesh.count = counts[s][tier];
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.stats = [0, 1, 2].map((tier) => counts[0][tier] + counts[1][tier]);
  }
}
