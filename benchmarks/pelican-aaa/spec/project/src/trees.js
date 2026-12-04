import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, LAKE, TERRAIN_SIZE } from './terrain.js';
import { rng } from './grass.js';

// LOD switch distances (m): level 0 → 1 at 30 m, level 1 → 2 at 80 m.
export const TREE_LOD = [0, 30, 80];

const BROADLEAF_VARIANTS = 4;
const PINE_VARIANTS = 2;
const MIN_SPACING = 5.5; // m

const WOOD = new THREE.Color(0x5a4330);
const LEAF = [new THREE.Color(0x3d6b22), new THREE.Color(0x4f7d2a), new THREE.Color(0x2f5a1e), new THREE.Color(0x667f2c)];
const PINE = new THREE.Color(0x3d6e3f);

// ---------------------------------------------------------------------------
// Geometry helpers: every part is indexed, has position + normal + color.
// ---------------------------------------------------------------------------
function paint(geo, color, shade) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  for (let i = 0; i < pos.count; i++) {
    const k = shade ? shade(pos.getX(i), pos.getY(i), pos.getZ(i), min, max) : 1;
    col[i * 3] = color.r * k; col[i * 3 + 1] = color.g * k; col[i * 3 + 2] = color.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function clean(geo) {
  geo.deleteAttribute('uv');
  return geo;
}

/** Tapered cylinder from point a to point b. */
function limb(a, b, r0, r1, radial) {
  const len = a.distanceTo(b);
  const geo = clean(new THREE.CylinderGeometry(r1, r0, len, radial, 1, true));
  geo.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  geo.applyQuaternion(q);
  geo.translate(a.x, a.y, a.z);
  return paint(geo, WOOD, (x, y, z, mn, mx) => 0.75 + 0.25 * ((y - mn.y) / Math.max(0.01, mx.y - mn.y)));
}

/** Displaced icosahedron leaf clump (smooth normals, darker underside). */
function clump(center, radius, detail, color, seed) {
  let geo = new THREE.IcosahedronGeometry(radius, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const d = 1 + 0.22 * Math.sin(n.x * 5.1 + seed) * Math.sin(n.y * 4.3 + seed * 1.7) * Math.sin(n.z * 4.7 + seed * 0.6)
      + 0.08 * Math.sin(n.x * 13 + n.z * 11 + seed);
    v.multiplyScalar(d);
    v.y *= 0.82; // slightly flattened
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.translate(center.x, center.y, center.z);
  geo.computeVertexNormals();
  return paint(geo, color, (x, y, z, mn, mx) => 0.5 + 0.5 * ((y - mn.y) / Math.max(0.01, mx.y - mn.y)));
}

function cone(baseY, height, radius, radial, color, seed) {
  const geo = clean(new THREE.ConeGeometry(radius, height, radial, 2, true));
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + 0.12 * Math.sin(a * 5 + seed); // ragged skirt
    pos.setX(i, x * k); pos.setZ(i, z * k);
  }
  geo.translate(0, baseY + height / 2, 0);
  geo.computeVertexNormals();
  return paint(geo, color, (x, y, z, mn, mx) => 0.55 + 0.45 * ((y - mn.y) / Math.max(0.01, mx.y - mn.y)));
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Broadleaf tree: returns { levels: [[wood, leaves], [wood, leaves], [low]], clumps: Vector3[] } in local space. */
function broadleaf(seed) {
  const r = rng(seed);
  const H = 4.2 + r() * 1.6; // trunk height to the crown base
  const leaf = LEAF[seed % LEAF.length];

  // Level 0: trunk + 4 branches + 5 clumps.
  const wood0 = [limb(V(0, -0.3, 0), V(0, H + 1.2, 0), 0.3, 0.14, 10)];
  const clumps = [];
  const nb = 4;
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * Math.PI * 2 + r() * 0.8;
    const y0 = H * (0.55 + 0.35 * (i / nb));
    const reach = 1.6 + r() * 1.2;
    const end = V(Math.cos(a) * reach, y0 + 1.2 + r() * 0.8, Math.sin(a) * reach);
    wood0.push(limb(V(0, y0, 0), end, 0.12, 0.05, 6));
    clumps.push({ c: end.clone().add(V(0, 0.5, 0)), r: 1.5 + r() * 0.5 });
  }
  clumps.push({ c: V(0, H + 2.1, 0), r: 2.0 + r() * 0.4 });
  const leaves0 = clumps.map((k, i) => clump(k.c, k.r, 2, leaf, seed * 3 + i));

  // Level 1: trunk + 2 big clumps.
  const wood1 = [limb(V(0, -0.3, 0), V(0, H + 0.6, 0), 0.3, 0.16, 6)];
  const leaves1 = [
    clump(V(0.3, H + 0.9, 0.2), 2.6, 1, leaf, seed * 5),
    clump(V(-0.4, H + 2.3, -0.2), 2.1, 1, leaf, seed * 5 + 1),
  ];

  // Level 2: low-poly cone + stub (single mesh, vertex colours).
  const low = [
    limb(V(0, -0.3, 0), V(0, H * 0.6, 0), 0.3, 0.2, 5),
    cone(H * 0.35, 4.6, 3.0, 7, leaf, seed),
  ];

  return {
    levels: [[mergeGeometries(wood0), mergeGeometries(leaves0)], [mergeGeometries(wood1), mergeGeometries(leaves1)], [mergeGeometries(low)]],
    clumps: clumps.map((k) => k.c),
  };
}

/** Pine: trunk + stacked ragged cones. */
function pine(seed) {
  const r = rng(seed);
  const H = 9 + r() * 3;
  const tiers0 = 5, tiers1 = 2;
  const stack = (n, radial) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      out.push(cone(1.6 + t * (H - 3), (H - 1.2) / n * 1.9, 2.6 * (1 - t * 0.75), radial, PINE, seed + i));
    }
    return out;
  };
  const wood0 = [limb(V(0, -0.3, 0), V(0, H, 0), 0.26, 0.06, 8)];
  const wood1 = [limb(V(0, -0.3, 0), V(0, H * 0.8, 0), 0.26, 0.1, 5)];
  const low = [limb(V(0, -0.3, 0), V(0, 2, 0), 0.26, 0.2, 4), cone(1.4, H - 1.2, 2.5, 6, PINE, seed)];
  return {
    levels: [[mergeGeometries(wood0), mergeGeometries(stack(tiers0, 12))], [mergeGeometries(wood1), mergeGeometries(stack(tiers1, 8))], [mergeGeometries(low)]],
    clumps: [],
  };
}

/**
 * N trees off road and lake, 3 LOD levels (CPU-selected, instanced per variant/level/part; D16).
 * Group.update(camera) re-buckets LOD levels; call each frame.
 * Group.leafClumps: world positions of level-0 leaf clump centres (falling leaves, T07).
 */
export function createTrees(count, road) {
  const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  const lowMat = leafMat;

  const variants = [];
  for (let i = 0; i < BROADLEAF_VARIANTS; i++) variants.push(broadleaf(101 + i * 17));
  for (let i = 0; i < PINE_VARIANTS; i++) variants.push(pine(503 + i * 29));

  const group = new THREE.Group();
  group.name = 'trees';
  const leafClumps = [];
  const rand = rng(0x7ee5);
  const limit = TERRAIN_SIZE / 2 - 12;
  const cell = new Map();
  const key = (x, z) => `${Math.floor(x / MIN_SPACING)},${Math.floor(z / MIN_SPACING)}`;
  const tooClose = (x, z) => {
    const cx = Math.floor(x / MIN_SPACING), cz = Math.floor(z / MIN_SPACING);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const p = cell.get(`${cx + dx},${cz + dz}`);
      if (p && Math.hypot(p[0] - x, p[1] - z) < MIN_SPACING) return true;
    }
    return false;
  };

  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  const quat = new THREE.Quaternion(), scl = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const trees = [];
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 200) {
    tries++;
    const x = (rand() * 2 - 1) * limit, z = (rand() * 2 - 1) * limit;
    const d = road.distanceTo(x, z);
    if (d < road.width / 2 + 4.5) continue;
    if (rand() > 0.3 + 0.7 * Math.exp(-(d - 6) / 45)) continue; // denser near the road
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius + 4) continue;
    const y = heightAt(x, z);
    if (y < 0.4 || y > 44) continue;
    const slope = Math.abs(heightAt(x + 1.5, z) - y) + Math.abs(heightAt(x, z + 1.5) - y);
    if (slope > 1.4) continue;
    if (tooClose(x, z)) continue;
    cell.set(key(x, z), [x, z]);

    // More pines on higher ground.
    const isPine = rand() < 0.15 + 0.5 * Math.min(1, y / 40);
    const vi = isPine ? BROADLEAF_VARIANTS + Math.floor(rand() * PINE_VARIANTS) : Math.floor(rand() * BROADLEAF_VARIANTS);
    const variant = variants[vi];
    const s = 0.8 + rand() * 0.55;

    m.compose(v.set(x, y, z), quat.setFromAxisAngle(UP, rand() * Math.PI * 2), scl.setScalar(s));
    trees.push({ vi, matrix: m.clone(), x, y, z, lod1: TREE_LOD[1] * Math.sqrt(s), lod2: TREE_LOD[2] * Math.sqrt(s), level: -1 });
    for (const c of variant.clumps) leafClumps.push(v.copy(c).applyMatrix4(m).clone());
    placed++;
  }

  // Instanced buckets (D16): one InstancedMesh per variant × LOD level × part → ≤ 30 draw calls.
  const perVariant = variants.map((_, vi) => trees.filter((t) => t.vi === vi).length);
  const buckets = variants.map((variant, vi) => variant.levels.map((parts) => parts.map((geo, pi) => {
    const mat = parts.length === 1 ? lowMat : (pi === 0 ? woodMat : leafMat);
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, perVariant[vi]));
    im.count = 0;
    im.castShadow = true;
    im.receiveShadow = true;
    im.frustumCulled = false; // instances span the whole map
    im.matrixAutoUpdate = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(im);
    return im;
  })));

  // CPU LOD: re-bucket only when the camera moved > 2 m (switch distances as THREE.LOD, scaled by √s).
  const last = new THREE.Vector3(Infinity, 0, 0);
  const counts = variants.map((vr) => vr.levels.map(() => 0));
  function update(camera) {
    if (!camera) return;
    const cp = camera.position;
    if (cp.distanceToSquared(last) < 4) return;
    last.copy(cp);
    for (const c of counts) c.fill(0);
    for (const t of trees) {
      const d = Math.hypot(t.x - cp.x, t.y - cp.y, t.z - cp.z);
      const level = d < t.lod1 ? 0 : d < t.lod2 ? 1 : 2;
      t.level = level;
      const i = counts[t.vi][level]++;
      for (const im of buckets[t.vi][level]) im.setMatrixAt(i, t.matrix);
    }
    buckets.forEach((lv, vi) => lv.forEach((parts, level) => parts.forEach((im) => {
      im.count = counts[vi][level];
      im.instanceMatrix.needsUpdate = true;
    })));
  }

  group.update = update;
  group.leafClumps = leafClumps;
  group.userData.leafClumps = leafClumps;
  group.userData.count = placed;
  group.userData.requested = count;
  group.dispose = () => {
    for (const lv of buckets) for (const parts of lv) for (const im of parts) im.dispose();
    for (const vr of variants) for (const lv of vr.levels) for (const g of lv) g.dispose();
    woodMat.dispose(); leafMat.dispose();
  };
  return group;
}
