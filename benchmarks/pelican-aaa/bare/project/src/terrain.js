// Procedural terrain heightfield, the winding road loop around the lake, and their meshes.
import * as THREE from 'three';
import { createSimplex2D, fbm, ridged, smoothstep, clamp, lerp, mulberry32 } from './noise.js';

export const TERRAIN_SIZE = 840;
export const GRID = 512; // cells per side; GRID + 1 vertices per side
export const WATER_LEVEL = 0;
export const ROAD_HALF_WIDTH = 3.2;
export const LAKE_RADIUS = 72;

const HALF = TERRAIN_SIZE / 2;
const CELL = TERRAIN_SIZE / GRID;

export class Terrain {
  constructor(seed = 7) {
    this.noise = createSimplex2D(seed);
    this.noise2 = createSimplex2D(seed + 11);
    this.size = TERRAIN_SIZE;
    this.half = HALF;
    this.grid = GRID;
    this.cell = CELL;
    const n = GRID + 1;
    this.heights = new Float32Array(n * n);
    this.roadDist = new Float32Array(n * n).fill(1e9);
    this.roadHeight = new Float32Array(n * n);

    this.buildRoad();
    this.buildHeights();
    this.buildTexture();
  }

  // Natural terrain before the road is cut in.
  baseHeight(x, z) {
    const nz = this.noise;
    const r = Math.hypot(x, z);
    const valley = 0.3 + 0.7 * smoothstep(100, 280, r);
    let h = 4 + fbm(nz, x * 0.0045, z * 0.0045, 5) * 14 * valley + smoothstep(90, 260, r) * 6 + fbm(this.noise2, x * 0.02, z * 0.02, 3) * 1.6;
    // Mountains ring the valley.
    h += smoothstep(240, 400, r) * (25 + ridged(this.noise2, x * 0.006, z * 0.006, 5) * 70);
    // Lake basin with an irregular shoreline.
    const ang = Math.atan2(z, x);
    const lakeR = LAKE_RADIUS + Math.sin(ang * 3 + 0.7) * 10 + Math.sin(ang * 5 - 1.3) * 5 + nz(Math.cos(ang) * 2, Math.sin(ang) * 2) * 6;
    const basin = smoothstep(lakeR + 34, lakeR - 8, r);
    h = lerp(h, -5.5 - smoothstep(lakeR, 0, r) * 3, basin);
    return h;
  }

  roadRadius(theta) {
    return 150 + Math.sin(theta * 3 + 0.4) * 30 + Math.cos(theta * 5 + 1.1) * 12 + Math.sin(theta * 2 - 0.5) * 10;
  }

  buildRoad() {
    // Dense closed loop in XZ, resampled by arc length.
    const raw = [];
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      const r = this.roadRadius(t);
      raw.push(new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r));
    }
    const cum = [0];
    for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + raw[i % N].distanceTo(raw[i - 1]));
    const length = cum[N];
    const step = 1.0;
    const count = Math.floor(length / step);
    const pts = [];
    let j = 0;
    for (let k = 0; k < count; k++) {
      const s = (k / count) * length;
      while (cum[j + 1] < s) j++;
      const f = (s - cum[j]) / (cum[j + 1] - cum[j]);
      const a = raw[j], b = raw[(j + 1) % N];
      pts.push(new THREE.Vector2(lerp(a.x, b.x, f), lerp(a.y, b.y, f)));
    }
    // Road heights: follow terrain, heavily smoothed, kept above the water.
    let hs = pts.map((p) => this.baseHeight(p.x, p.y));
    for (let pass = 0; pass < 4; pass++) {
      const out = new Float32Array(count);
      const W = 30;
      for (let k = 0; k < count; k++) {
        let s = 0;
        for (let o = -W; o <= W; o++) s += hs[(k + o + count) % count];
        out[k] = s / (2 * W + 1);
      }
      hs = Array.from(out);
    }
    hs = hs.map((h) => Math.max(h, WATER_LEVEL + 1.6));
    this.road = { points: pts, heights: Float32Array.from(hs), length, count, spacing: length / count };
  }

  // Road sample at arc length s: position, tangent, normal (pointing left), height.
  roadFrame(s, out = {}) {
    const { points, heights, count, spacing, length } = this.road;
    s = ((s % length) + length) % length;
    const fi = s / spacing;
    const i0 = Math.floor(fi) % count;
    const i1 = (i0 + 1) % count;
    const f = fi - Math.floor(fi);
    const a = points[i0], b = points[i1];
    const x = lerp(a.x, b.x, f), z = lerp(a.y, b.y, f);
    // Smooth tangent from wider neighbours.
    const p0 = points[(i0 - 3 + count) % count], p1 = points[(i0 + 4) % count];
    let tx = p1.x - p0.x, tz = p1.y - p0.y;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    out.x = x; out.z = z;
    out.y = lerp(heights[i0], heights[i1], f);
    out.tx = tx; out.tz = tz;
    out.nx = tz; out.nz = -tx; // left of travel direction
    out.heading = Math.atan2(tx, tz);
    return out;
  }

  buildHeights() {
    const n = GRID + 1;
    const { points, heights } = this.road;
    const R = 18;
    const rc = Math.ceil(R / CELL);
    // Stamp a distance field around the road samples.
    for (let k = 0; k < points.length; k++) {
      const p = points[k];
      const gx = Math.round((p.x + HALF) / CELL);
      const gz = Math.round((p.y + HALF) / CELL);
      for (let dz = -rc; dz <= rc; dz++) {
        const iz = gz + dz;
        if (iz < 0 || iz >= n) continue;
        for (let dx = -rc; dx <= rc; dx++) {
          const ix = gx + dx;
          if (ix < 0 || ix >= n) continue;
          const wx = ix * CELL - HALF, wz = iz * CELL - HALF;
          const d = Math.hypot(wx - p.x, wz - p.y);
          const idx = iz * n + ix;
          if (d < this.roadDist[idx]) {
            this.roadDist[idx] = d;
            this.roadHeight[idx] = heights[k];
          }
        }
      }
    }
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const idx = iz * n + ix;
        const x = ix * CELL - HALF, z = iz * CELL - HALF;
        let h = this.baseHeight(x, z);
        const d = this.roadDist[idx];
        if (d < R) {
          const w = 1 - smoothstep(ROAD_HALF_WIDTH + 1.0, ROAD_HALF_WIDTH + 9, d);
          const shoulder = this.roadHeight[idx] - 0.12 * smoothstep(ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 2, d);
          h = lerp(h, shoulder, w);
        }
        this.heights[idx] = h;
      }
    }
  }

  // Bilinear height lookup (matches the GPU texture sampling).
  heightAt(x, z) {
    const n = GRID + 1;
    const fx = clamp((x + HALF) / CELL, 0, GRID - 0.001);
    const fz = clamp((z + HALF) / CELL, 0, GRID - 0.001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const h = this.heights;
    const a = h[iz * n + ix], b = h[iz * n + ix + 1];
    const c = h[(iz + 1) * n + ix], d = h[(iz + 1) * n + ix + 1];
    // Triangle interpolation that matches PlaneGeometry triangulation is close to bilinear at this density.
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  roadDistanceAt(x, z) {
    const n = GRID + 1;
    const ix = clamp(Math.round((x + HALF) / CELL), 0, GRID);
    const iz = clamp(Math.round((z + HALF) / CELL), 0, GRID);
    return this.roadDist[iz * n + ix];
  }

  normalAt(x, z, out = new THREE.Vector3()) {
    const e = CELL;
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  // RGBA float texture: height, grass mask, normal.x, normal.z. Used by grass and water shaders.
  buildTexture() {
    const n = GRID + 1;
    const data = new Float32Array(n * n * 4);
    const nrm = new THREE.Vector3();
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const idx = iz * n + ix;
        const x = ix * CELL - HALF, z = iz * CELL - HALF;
        const h = this.heights[idx];
        this.normalAt(x, z, nrm);
        const d = this.roadDist[idx];
        let mask = smoothstep(ROAD_HALF_WIDTH + 0.4, ROAD_HALF_WIDTH + 2.2, d);
        mask *= smoothstep(WATER_LEVEL + 0.25, WATER_LEVEL + 1.2, h);
        mask *= 1 - smoothstep(0.55, 0.8, 1 - nrm.y); // no grass on steep rock
        mask *= 1 - smoothstep(30, 60, h); // thin out on high mountains
        data[idx * 4] = h;
        data[idx * 4 + 1] = mask;
        data[idx * 4 + 2] = nrm.x;
        data[idx * 4 + 3] = nrm.z;
      }
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.FloatType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    this.texture = tex;
    this.textureUniforms = {
      uHeightTex: { value: tex },
      uTerrainOrigin: { value: new THREE.Vector2(-HALF, -HALF) },
      uTerrainSize: { value: TERRAIN_SIZE },
      uTexelHalf: { value: 0.5 / n },
      uTexScale: { value: GRID / n },
    };
  }

  createMesh() {
    const n = GRID + 1;
    const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, GRID, GRID);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const rng = mulberry32(99);
    const nrm = new THREE.Vector3();
    const cGrass = new THREE.Color(0x4f7a2a), cGrass2 = new THREE.Color(0x6d8f34);
    const cDirt = new THREE.Color(0x7a6343), cRock = new THREE.Color(0x77736b);
    const cSand = new THREE.Color(0xc9b98a), cMud = new THREE.Color(0x4a4232), cSnow = new THREE.Color(0xeef2f5);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      // PlaneGeometry rotated: vertex order is row-major from -z to +z after rotation.
      const x = pos.getX(i), z = pos.getZ(i);
      const ix = Math.round((x + HALF) / CELL), iz = Math.round((z + HALF) / CELL);
      const idx = iz * n + ix;
      const h = this.heights[idx];
      pos.setY(i, h);
      this.normalAt(x, z, nrm);
      const slope = 1 - nrm.y;
      const v = fbm(this.noise2, x * 0.05, z * 0.05, 3) * 0.5 + 0.5;
      c.copy(cGrass).lerp(cGrass2, v);
      c.lerp(cDirt, smoothstep(0.75, 0.25, v) * 0.35);
      c.lerp(cRock, smoothstep(0.2, 0.45, slope));
      c.lerp(cSand, smoothstep(WATER_LEVEL + 1.6, WATER_LEVEL + 0.4, h));
      c.lerp(cMud, smoothstep(WATER_LEVEL - 0.2, WATER_LEVEL - 2.5, h));
      c.lerp(cSnow, smoothstep(55, 75, h + v * 8) * smoothstep(0.5, 0.2, slope));
      const d = this.roadDist[idx];
      c.lerp(cDirt, smoothstep(ROAD_HALF_WIDTH + 3, ROAD_HALF_WIDTH + 0.5, d) * 0.85);
      const j = 0.92 + rng() * 0.16;
      colors[i * 3] = c.r * j;
      colors[i * 3 + 1] = c.g * j;
      colors[i * 3 + 2] = c.b * j;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const detail = makeDetailTexture();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detail,
      roughness: 0.95,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  createRoadMesh() {
    const { count } = this.road;
    const positions = [], uvs = [], normals = [], indices = [];
    const f = {};
    let v = 0;
    for (let k = 0; k <= count; k++) {
      const s = k * this.road.spacing;
      this.roadFrame(s, f);
      for (let side = 0; side < 2; side++) {
        const o = side === 0 ? ROAD_HALF_WIDTH : -ROAD_HALF_WIDTH;
        const x = f.x + f.nx * o, z = f.z + f.nz * o;
        positions.push(x, f.y + 0.06, z);
        normals.push(0, 1, 0);
        uvs.push(side, v);
      }
      v += this.road.spacing / (ROAD_HALF_WIDTH * 2);
      if (k < count) {
        const a = k * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const { map, roughness } = makeRoadTextures();
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughness,
      roughness: 1,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'road';
    return mesh;
  }
}

function makeDetailTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const nz = createSimplex2D(5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Tileable noise via torus mapping.
      const a = (x / size) * Math.PI * 2, b = (y / size) * Math.PI * 2;
      const n1 = nz(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + Math.cos(b) * 3);
      const n2 = nz(Math.cos(a) * 12, Math.sin(b) * 12 + Math.sin(a) * 2);
      const v = 0.82 + n1 * 0.1 + n2 * 0.08;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = clamp(v * 255, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(TERRAIN_SIZE / 6, TERRAIN_SIZE / 6);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRoadTextures() {
  const w = 256, h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rc = document.createElement('canvas');
  rc.width = w; rc.height = h;
  const rctx = rc.getContext('2d');
  const rng = mulberry32(3);
  ctx.fillStyle = '#404145';
  ctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#e4e4e4';
  rctx.fillRect(0, 0, w, h);
  // Aggregate speckle.
  for (let i = 0; i < 6000; i++) {
    const g = 52 + rng() * 22;
    ctx.fillStyle = `rgb(${g},${g},${g + 3})`;
    const x = rng() * w, y = rng() * h, s = 1 + rng() * 2;
    ctx.fillRect(x, y, s, s);
    rctx.fillStyle = `rgb(${(210 + rng() * 45) | 0},0,0)`;
    rctx.fillRect(x, y, s, s);
  }
  // Wheel tracks: slightly polished.
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.03)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.03)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Edge lines and dashed center line.
  ctx.fillStyle = '#d9d6cc';
  ctx.fillRect(10, 0, 6, h);
  ctx.fillRect(w - 16, 0, 6, h);
  ctx.fillStyle = '#e8c14a';
  ctx.fillRect(w / 2 - 3, 0, 6, h * 0.5);
  rctx.fillStyle = '#909090';
  rctx.fillRect(10, 0, 6, h);
  rctx.fillRect(w - 16, 0, 6, h);
  rctx.fillRect(w / 2 - 3, 0, 6, h * 0.5);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  const roughness = new THREE.CanvasTexture(rc);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = 8;
  return { map, roughness };
}
