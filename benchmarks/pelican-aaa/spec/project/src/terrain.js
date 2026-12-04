import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
export const TERRAIN_SIZE = 640;      // m, square centred on origin
export const TERRAIN_SEGMENTS = 400;  // grid cells per side (1.6 m)
export const ROAD_WIDTH = 4;          // m
export const LAKE = { x: 30, z: -25, radius: 35, depth: 4 }; // water surface at y = 0 (T03)

const FLAT_INNER = ROAD_WIDTH / 2 + 2; // fully flat to road height inside this distance
const FLAT_BLEND = 8;                  // blend width outside FLAT_INNER
const LAKE_BLEND = 25;                 // shore blend width outside the lake radius
const ROAD_SPACING = 0.5;              // m between dense road samples
const GRID_CELL = 8;                   // m, spatial hash cell for road lookups

// ---------------------------------------------------------------------------
// Noise (own code): seeded 2D Perlin gradient noise + fBm
// ---------------------------------------------------------------------------
const PERM = new Uint8Array(512);
(function seed(s) {
  const p = Array.from({ length: 256 }, (_, i) => i);
  let x = s >>> 0;
  for (let i = 255; i > 0; i--) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const j = x % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
})(1337);

const S = Math.SQRT1_2;
const GX = [1, -1, 0, 0, S, -S, S, -S];
const GY = [0, 0, 1, -1, S, S, -S, -S];
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function perlin(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const u = fade(xf), v = fade(yf);
  const aa = PERM[PERM[X] + Y] & 7, ab = PERM[PERM[X] + Y + 1] & 7;
  const ba = PERM[PERM[X + 1] + Y] & 7, bb = PERM[PERM[X + 1] + Y + 1] & 7;
  const x1 = lerp(GX[aa] * xf + GY[aa] * yf, GX[ba] * (xf - 1) + GY[ba] * yf, u);
  const x2 = lerp(GX[ab] * xf + GY[ab] * (yf - 1), GX[bb] * (xf - 1) + GY[bb] * (yf - 1), u);
  return lerp(x1, x2, v) * 1.4; // ≈ [-1, 1]
}

export function fbm(x, y, octaves = 5) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    // Rotate each octave slightly to hide grid alignment.
    const rx = x * 0.8 - y * 0.6, ry = x * 0.6 + y * 0.8;
    x = rx; y = ry;
    sum += amp * perlin(x * freq + i * 17.1, y * freq - i * 9.7);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Raw hills before road flattening and lake carving. */
function baseHeight(x, z) {
  const hills = fbm(x * 0.006 + 11.3, z * 0.006 - 4.1, 5);
  const detail = fbm(x * 0.05, z * 0.05, 3);
  const r = Math.hypot(x, z);
  const rn = perlin(x * 0.012 + 3.3, z * 0.012 + 7.7);
  const ridge = 1 - Math.sqrt(rn * rn + 0.02); // soft crease: no saw-tooth on the grid
  const mountains = smoothstep(200, 310, r) * (22 + 40 * ridge * ridge);
  const h = 6 + hills * 14 + detail * 0.5 + mountains;
  // Soft floor at 1.5 m so only the lake basin goes below water level.
  const k = 2;
  return 0.5 * (h + 1.5 + Math.sqrt((h - 1.5) * (h - 1.5) + k));
}

// ---------------------------------------------------------------------------
// Road: closed CatmullRomCurve3, heights smoothed along the loop
// ---------------------------------------------------------------------------
let road = null;

export function createRoad() {
  if (road) return road;

  const radii = [128, 150, 122, 140, 156, 126, 136, 152, 120, 146, 130, 142];
  const ctrl = radii.map((r, i) => {
    const a = (i / radii.length) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r * 0.88);
  });
  const flat = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  flat.arcLengthDivisions = 4000;

  // Dense samples in xz, heights from terrain, then smoothed (gentle grades).
  const n0 = Math.round(flat.getLength() / ROAD_SPACING);
  const pts = flat.getSpacedPoints(n0).slice(0, n0);
  let ys = pts.map((p) => baseHeight(p.x, p.z));
  const radius = 40; // samples (20 m) box filter, 4 passes ≈ gaussian
  for (let pass = 0; pass < 4; pass++) {
    const out = new Array(n0);
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += ys[(k + n0) % n0];
    for (let i = 0; i < n0; i++) {
      out[i] = acc / (2 * radius + 1);
      acc += ys[(i + radius + 1) % n0] - ys[(i - radius + n0) % n0];
    }
    ys = out;
  }

  // Final curve with heights: one control point every 4 m.
  const step = 8;
  const ctrl3 = [];
  for (let i = 0; i < n0; i += step) ctrl3.push(new THREE.Vector3(pts[i].x, ys[i] + 0.0, pts[i].z));
  const curve = new THREE.CatmullRomCurve3(ctrl3, true, 'centripetal');
  curve.arcLengthDivisions = 6000;
  const length = curve.getLength();

  // Dense lookup table from the final curve (single source for heights).
  const n = Math.round(length / ROAD_SPACING);
  const dense = curve.getSpacedPoints(n).slice(0, n);
  const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
  const grid = new Map();
  for (let i = 0; i < n; i++) {
    sx[i] = dense[i].x; sy[i] = dense[i].y; sz[i] = dense[i].z;
    const key = cellKey(Math.floor(sx[i] / GRID_CELL), Math.floor(sz[i] / GRID_CELL));
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push(i);
  }

  const result = { dist: 0, y: 0, s: 0, index: 0 };

  /** Nearest point on the road centreline (xz). Returns shared object. */
  function nearest(x, z, maxRing = 1) {
    const cx = Math.floor(x / GRID_CELL), cz = Math.floor(z / GRID_CELL);
    let best = -1, bestD = Infinity;
    for (let ring = maxRing; best < 0; ring += 3) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          const list = grid.get(cellKey(cx + dx, cz + dz));
          if (!list) continue;
          for (const i of list) {
            const ddx = sx[i] - x, ddz = sz[i] - z;
            const d = ddx * ddx + ddz * ddz;
            if (d < bestD) { bestD = d; best = i; }
          }
        }
      }
      if (best < 0 && maxRing === 1) {
        // Far from the road: callers that only need the blend zone stop here.
        result.dist = Infinity; result.y = 0; result.s = 0; result.index = -1;
        return result;
      }
      if (ring > 100) break;
    }
    // Refine on the two adjacent segments.
    let fd = Math.sqrt(bestD), fy = sy[best], fs = best;
    for (const j of [(best - 1 + n) % n, best]) {
      const k = (j + 1) % n;
      const ax = sx[j], az = sz[j], bx = sx[k] - ax, bz = sz[k] - az;
      const len2 = bx * bx + bz * bz;
      const t = clamp01(((x - ax) * bx + (z - az) * bz) / len2);
      const px = ax + bx * t - x, pz = az + bz * t - z;
      const d = Math.hypot(px, pz);
      if (d < fd) { fd = d; fy = sy[j] + (sy[k] - sy[j]) * t; fs = j + t; }
    }
    result.dist = fd; result.y = fy; result.s = (fs / n) * length; result.index = best;
    return result;
  }

  const tmpT = new THREE.Vector3();
  road = {
    curve,
    length,
    width: ROAD_WIDTH,
    /** s in metres along the loop (wraps). */
    sample(s) {
      const u = (((s / length) % 1) + 1) % 1;
      const pos = curve.getPointAt(u);
      const tangent = curve.getTangentAt(u, tmpT).clone();
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize(); // points to the right of travel
      return { pos, tangent, normal };
    },
    /** Horizontal distance from (x, z) to the road centreline. */
    distanceTo(x, z) { return nearest(x, z, 2).dist; },
    /** { dist, y, s } of the nearest centreline point (shared object; copy if kept). */
    nearest(x, z) { return nearest(x, z, 2); },
    _blendLookup: (x, z) => nearest(x, z, 1),
  };
  return road;
}

function cellKey(i, j) { return (i + 4096) * 8192 + (j + 4096); }

// ---------------------------------------------------------------------------
// Height field
// ---------------------------------------------------------------------------
const info = { h: 0, roadDist: Infinity, lakeDist: Infinity };

function heightInfo(x, z) {
  const rd = createRoad();
  let h = baseHeight(x, z);

  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (ld < LAKE.radius + LAKE_BLEND) {
    const q = ld / LAKE.radius;
    const basin = ld < LAKE.radius ? -LAKE.depth * (1 - q * q) : (ld - LAKE.radius) * 0.12;
    h = lerp(basin, h, smoothstep(LAKE.radius, LAKE.radius + LAKE_BLEND, ld));
  }

  const n = rd._blendLookup(x, z);
  if (n.dist < FLAT_INNER + FLAT_BLEND) {
    h = lerp(n.y, h, smoothstep(FLAT_INNER, FLAT_INNER + FLAT_BLEND, n.dist));
  }
  info.h = h; info.roadDist = n.dist; info.lakeDist = ld;
  return info;
}

/** Ground height at world (x, z), road flattened and lake carved. */
export function heightAt(x, z) {
  return heightInfo(x, z).h;
}

// ---------------------------------------------------------------------------
// Meshes
// ---------------------------------------------------------------------------
export function createTerrain(rd = createRoad()) {
  void rd; // heights already depend on the shared road
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const count = pos.count;
  const roadDist = new Float32Array(count);
  const lakeDist = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const r = heightInfo(pos.getX(i), pos.getZ(i));
    pos.setY(i, r.h);
    roadDist[i] = r.roadDist;
    lakeDist[i] = r.lakeDist;
  }
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal;
  const colors = new Float32Array(count * 3);
  const grassA = new THREE.Color(0x4f7a2c), grassB = new THREE.Color(0x7d9a3a), dry = new THREE.Color(0x9a9248);
  const dirt = new THREE.Color(0x7a6040), rock = new THREE.Color(0x77736c), sand = new THREE.Color(0xb8a77a);
  const mud = new THREE.Color(0x4a4232), snow = new THREE.Color(0xeef2f5);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const slope = 1 - nrm.getY(i);
    const n1 = fbm(x * 0.02, z * 0.02, 3) * 0.5 + 0.5;
    const n2 = perlin(x * 0.15, z * 0.15) * 0.5 + 0.5;
    c.copy(grassA).lerp(grassB, n1);
    c.lerp(dry, smoothstep(0.55, 0.85, n2 * n1 + 0.2) * 0.5);
    // Worn dirt shoulders beside the road.
    c.lerp(dirt, (1 - smoothstep(ROAD_WIDTH / 2 + 0.3, ROAD_WIDTH / 2 + 2.5 + n2 * 1.5, roadDist[i])) * 0.85);
    // Lake shore: sand, then mud under water.
    const shore = 1 - smoothstep(LAKE.radius - 2, LAKE.radius + 5 + n2 * 3, lakeDist[i]);
    c.lerp(sand, shore);
    c.lerp(mud, 1 - smoothstep(-1.5, 0, y));
    // Rock on steep slopes, snow on high peaks.
    c.lerp(rock, smoothstep(0.22, 0.4, slope + (n2 - 0.5) * 0.08));
    c.lerp(snow, smoothstep(52, 60, y + n1 * 6) * (1 - smoothstep(0.35, 0.55, slope)));
    const v = 0.9 + n2 * 0.2;
    colors[i * 3] = c.r * v; colors[i * 3 + 1] = c.g * v; colors[i * 3 + 2] = c.b * v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  return mesh;
}

/** Canvas texture: asphalt grain, edge lines, centre dashes. One tile = 4 m × 8 m. */
function roadTexture() {
  const W = 256, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#3b3b3d';
  g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H);
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < img.data.length; i += 4) {
    const k = (rnd() - 0.5) * 34 + (rnd() < 0.02 ? 30 : 0);
    img.data[i] += k; img.data[i + 1] += k; img.data[i + 2] += k * 0.95;
  }
  g.putImageData(img, 0, 0);
  // Darker wheel tracks.
  g.fillStyle = 'rgba(20,20,22,0.18)';
  for (const x of [0.22, 0.38, 0.62, 0.78]) g.fillRect(x * W - 10, 0, 20, H);
  // Edge lines (solid) and centre dashes: 3 m dash, 5 m gap.
  g.fillStyle = 'rgba(235,235,225,0.85)';
  g.fillRect(W * 0.04, 0, W * 0.03, H);
  g.fillRect(W * 0.93, 0, W * 0.03, H);
  g.fillStyle = 'rgba(240,205,90,0.9)';
  g.fillRect(W * 0.49, 0, W * 0.025, H * (3 / 8));
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Ribbon mesh along the road curve, 1 row per metre, slightly above the terrain. */
export function createRoadMesh(rd = createRoad()) {
  const rows = Math.ceil(rd.length);
  const cols = 4; // skirt-left, left, right, skirt-right
  const half = rd.width / 2;
  const positions = new Float32Array((rows + 1) * cols * 3);
  const uvs = new Float32Array((rows + 1) * cols * 2);
  const across = [[-half - 0.35, -0.12, -0.02], [-half, 0.06, 0], [half, 0.06, 1], [half + 0.35, -0.12, 1.02]];
  for (let r = 0; r <= rows; r++) {
    const s = (r / rows) * rd.length;
    const { pos, normal } = rd.sample(s);
    for (let c = 0; c < cols; c++) {
      const [off, dy, u] = across[c];
      const o = (r * cols + c) * 3;
      positions[o] = pos.x + normal.x * off;
      positions[o + 1] = pos.y + dy;
      positions[o + 2] = pos.z + normal.z * off;
      uvs[(r * cols + c) * 2] = u;
      uvs[(r * cols + c) * 2 + 1] = s / 8;
    }
  }
  const index = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + cols;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: roadTexture(), roughness: 0.88, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'road';
  mesh.receiveShadow = true;
  return mesh;
}
