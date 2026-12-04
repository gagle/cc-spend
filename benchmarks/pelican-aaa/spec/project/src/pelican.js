import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { getShader } from './shaders.js';

// Procedural pelican that rides the bicycle (D3). Group space = bike-local space
// (+Z forward, +Y up, left = +X). The group is parented to bike.group when possible.
export const PELICAN_SHADERS = ['rim.vert.glsl', 'rim.frag.glsl'];

const FOOT_H = 0.034;      // ankle height above the sole
const PEDAL_TOP = 0.012;   // pedal tread top above the pedal marker (bicycle.js)
const ANKLE_BACK = 0.03;   // ankle sits behind the pedal axle, ball of foot on the pedal
const UPPER_ARM = 0.38;
const FOREARM = 0.44;
const HAND = 0.2;
const BODY_PITCH = -0.6;   // body axis rises to the front

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (e0, e1, x) => { const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ---------- Materials ----------
function makeMaterials() {
  return {
    plumage: new THREE.MeshPhysicalMaterial({ color: '#f5eee8', roughness: 0.82, sheen: 1, sheenRoughness: 0.45, sheenColor: '#fff2e2' }),
    feather: new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.75, sheen: 0.8, sheenRoughness: 0.4, sheenColor: '#ffffff', side: THREE.DoubleSide }),
    beak: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    pouch: new THREE.MeshPhysicalMaterial({
      color: '#f2a35c', emissive: '#4a1405', roughness: 0.42, sheen: 0.7, sheenColor: '#ff5a32',
      clearcoat: 0.25, side: THREE.DoubleSide,
    }),
    skin: new THREE.MeshPhysicalMaterial({ color: '#f08a2c', roughness: 0.55, clearcoat: 0.2, sheen: 0.3, sheenColor: '#ffb070' }),
    web: new THREE.MeshPhysicalMaterial({ color: '#ec7d22', roughness: 0.6, side: THREE.DoubleSide }),
    sclera: new THREE.MeshPhysicalMaterial({ color: '#f4e9b8', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    iris: new THREE.MeshPhysicalMaterial({ color: '#7a3b1a', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.02 }),
    pupil: new THREE.MeshPhysicalMaterial({ color: '#050505', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0 }),
    cornea: new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0, clearcoat: 1, clearcoatRoughness: 0, transparent: true, opacity: 0.12, depthWrite: false }),
    eyeRing: new THREE.MeshPhysicalMaterial({ color: '#f2b07a', roughness: 0.5 }),
  };
}

function makeRimMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: getShader('rim.vert.glsl'),
    fragmentShader: getShader('rim.frag.glsl'),
    uniforms: {
      uRimColor: { value: new THREE.Color('#ffe6c4') },
      uRimPower: { value: 3.0 },
      uIntensity: { value: 0.55 },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

// D5: overlay = same geometry, rim ShaderMaterial, child of the base mesh.
function addRim(mesh, rimMat) {
  let rim;
  if (mesh.isSkinnedMesh) {
    rim = new THREE.SkinnedMesh(mesh.geometry, rimMat);
    mesh.add(rim);
    rim.bind(mesh.skeleton, mesh.bindMatrix.clone());
  } else {
    rim = new THREE.Mesh(mesh.geometry, rimMat);
    mesh.add(rim);
  }
  rim.name = mesh.name + 'Rim';
  rim.renderOrder = 2;
  rim.castShadow = false;
  rim.receiveShadow = false;
  rim.frustumCulled = mesh.frustumCulled;
  return rim;
}

// ---------- Geometry ----------
function bodyGeometry() {
  const g = new THREE.SphereGeometry(1, 96, 64);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); // unit sphere, +Z = body front
    const { x, y, z } = v;
    let px = x * 0.17, py = y * 0.19, pz = z * 0.33;
    // Breast: full and round to the front and below.
    const breast = smooth(-0.1, 0.8, z) * smooth(0.6, -0.6, y);
    px *= 1 + 0.12 * breast; py -= 0.035 * breast; pz += 0.03 * breast;
    // Back: flatter on top.
    if (y > 0) py *= 1 - 0.18 * y * y * smooth(-0.6, 0.4, z);
    // Tail taper: narrow, longer, slightly flattened.
    if (z < 0) {
      const t = -z;
      const k = 1 - 0.62 * t * t;
      px *= k; py *= 1 - 0.5 * t * t; pz *= 1 + 0.32 * t * t;
      py += 0.025 * t * t;
    }
    // Neck root swelling at the top front.
    const neck = smooth(0.45, 0.95, z) * smooth(0.0, 0.7, y);
    py += 0.04 * neck; pz += 0.02 * neck;
    // Fine feather ripple.
    const ripple = 1 + 0.012 * Math.sin(38 * x + 3 * z) * Math.sin(31 * y) * Math.sin(27 * z + 2 * y);
    p.setXYZ(i, px * ripple, py * ripple, pz * ripple);
  }
  g.rotateX(BODY_PITCH);
  g.computeVertexNormals();
  return g;
}

function headGeometry() {
  const g = new THREE.SphereGeometry(1, 64, 48);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let px = x * 0.05, py = y * 0.056, pz = z * 0.078;
    // Flat cheeks, forehead slopes into the beak, short crest at the back of the crown.
    px *= 1 - 0.15 * smooth(0.2, 1, z);
    py *= 1 - 0.25 * smooth(0.3, 1, z) * smooth(-0.2, 0.8, y);
    const crest = smooth(0.4, 0.95, y) * smooth(0.1, -0.7, z);
    py += 0.022 * crest; pz -= 0.03 * crest;
    p.setXYZ(i, px, py, pz);
  }
  g.computeVertexNormals();
  return g;
}

function beakPart(halfW, height, len, upper) {
  const shape = new THREE.Shape();
  if (upper) {
    shape.moveTo(-halfW, 0);
    shape.absellipse(0, 0, halfW, height, Math.PI, 0, true);
    shape.lineTo(-halfW, 0);
  } else {
    shape.absellipse(0, 0, halfW, height, 0, Math.PI * 2, false);
  }
  let g = new THREE.ExtrudeGeometry(shape, { depth: len, steps: 48, bevelEnabled: false, curveSegments: 20 });
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-6);
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const base = new THREE.Color(upper ? '#c99c94' : '#d7a585');
  const mid = new THREE.Color('#e8c46a');
  const tip = new THREE.Color('#ff9f1c');
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = p.getZ(i) / len;
    const taper = (1 - 0.5 * t) * (t > 0.9 ? 1 - 0.55 * smooth(0.9, 1, t) : 1);
    let x = p.getX(i) * taper * (upper ? 1 + 0.15 * smooth(0.85, 0.97, t) : 1);
    let y = p.getY(i) * taper;
    y -= 0.028 * t * t; // gentle droop
    if (upper) y -= 0.03 * smooth(0.88, 1, t) * smooth(0.88, 1, t) + (y < 0 ? 0 : 0.006 * smooth(0.9, 1, t)); // hook
    p.setXYZ(i, x, y, p.getZ(i));
    c.copy(base).lerp(mid, smooth(0.15, 0.75, t));
    if (upper) c.lerp(tip, smooth(0.86, 0.95, t));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

// Throat pouch membrane between the lower-mandible edges; sags under its own weight.
function createPouch(len, halfW, mat) {
  const NU = 44, NV = 26;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array((NU + 1) * (NV + 1) * 3);
  const idx = [];
  for (let i = 0; i < NU; i++) {
    for (let j = 0; j < NV; j++) {
      const a = i * (NV + 1) + j, b = a + NV + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  g.setIndex(idx);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'pouch';
  function shape(jiggle, sway) {
    let k = 0;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const w = halfW * (1 - 0.5 * u) * 0.92 + 0.012 * (1 - u) * (1 - u);
      const sag = (0.016 + 0.13 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 1.2)) * Math.sqrt(1 - u)
        * (1 + jiggle * Math.sin(Math.PI * u));
      const z = u * len;
      const droop = -0.028 * u * u; // follows the lower mandible droop
      for (let j = 0; j <= NV; j++) {
        const v = j / NV;
        const s = Math.sin(Math.PI * v);
        const x = w * Math.cos(Math.PI * v) * (1 + 0.25 * s * (1 - u)) + sway * s * s * sag;
        const y = droop - sag * Math.pow(s, 0.85) - 0.004;
        pos[k++] = x; pos[k++] = y; pos[k++] = z;
      }
    }
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  }
  shape(0, 0);
  g.computeBoundingSphere();
  return { mesh, shape };
}

function featherGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 4, 12).translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const xs = p.getX(i), t = p.getY(i);
    const prof = smooth(0, 0.18, t) * Math.pow(Math.max(1 - Math.pow(t, 3.5), 0), 0.5) * 0.85 + 0.06 * (1 - t);
    let x = xs * prof * (xs < 0 ? 0.7 : 1);
    const z = 0.1 * t * t + 0.035 * (1 - Math.abs(xs) * 2) * prof;
    p.setXYZ(i, x, t, z);
  }
  g.rotateY(Math.PI / 2); // width along Z, curvature along X (wing normal)
  g.computeVertexNormals();
  return g;
}

function taperedLimb(r0, r1, len, radial = 16) {
  return new THREE.CylinderGeometry(r1, r0, len, radial, 6).translate(0, len / 2, 0);
}

function footGeometry() {
  // Totipalmate foot: four toes joined by web, all in one plate. Ankle at origin, sole at y = -FOOT_H.
  const toes = [[-0.42, 0.105], [-0.12, 0.125], [0.18, 0.115], [0.46, 0.07]]; // [angle from +Z, length]
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.022);
  const pts = toes.map(([a, l]) => new THREE.Vector2(Math.sin(a) * l, Math.cos(a) * l));
  shape.lineTo(pts[0].x * 0.25, pts[0].y * 0.25);
  for (let i = 0; i < pts.length; i++) {
    shape.lineTo(pts[i].x, pts[i].y);
    if (i < pts.length - 1) {
      const m = pts[i].clone().add(pts[i + 1]).multiplyScalar(0.39);
      shape.quadraticCurveTo(m.x, m.y, pts[i + 1].x, pts[i + 1].y);
    }
  }
  shape.lineTo(pts[3].x * 0.25, pts[3].y * 0.25);
  shape.lineTo(0, -0.022);
  const web = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 8 });
  // Shape XY → foot XZ plane, extrude along -Y.
  web.rotateX(Math.PI / 2).translate(0, -FOOT_H + 0.008, 0);
  return { web, toes };
}

// ---------- 2-bone IK ----------
const _u = new THREE.Vector3(), _w = new THREE.Vector3();
/** Law-of-cosines 2-bone IK. Writes knee and end into outK / outE; returns reach clamp error. */
function solveTwoBone(H, T, a, b, pole, outK, outE) {
  _u.subVectors(T, H);
  const d0 = Math.max(_u.length(), 1e-6);
  _u.divideScalar(d0);
  const d = THREE.MathUtils.clamp(d0, Math.abs(a - b) + 1e-5, a + b - 1e-5);
  const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _w.copy(pole).addScaledVector(_u, -pole.dot(_u)).normalize();
  outK.copy(H).addScaledVector(_u, a * cosA).addScaledVector(_w, a * sinA);
  outE.copy(H).addScaledVector(_u, d);
}

const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _bm = new THREE.Matrix4();
/** World quaternion with local +Y along dir and local +Z as close as possible to hint. */
function basisQuat(dir, hint, out) {
  _by.copy(dir).normalize();
  _bz.copy(hint).addScaledVector(_by, -hint.dot(_by));
  if (_bz.lengthSq() < 1e-8) _bz.set(0, 0, 1).addScaledVector(_by, -_by.z);
  _bz.normalize();
  _bx.crossVectors(_by, _bz);
  _bm.makeBasis(_bx, _by, _bz);
  return out.setFromRotationMatrix(_bm);
}
const _pq = new THREE.Quaternion();
function setWorldQuat(obj, qWorld, parentWorldQ) {
  obj.quaternion.copy(parentWorldQ ?? obj.parent.getWorldQuaternion(_pq)).invert().multiply(qWorld);
}

// ---------- Pelican ----------
export function createPelican(bike) {
  const mat = makeMaterials();
  const rimMat = makeRimMaterial();
  const group = new THREE.Group();
  group.name = 'pelican';
  const rims = [];

  const seatPos = bike.seat.position.clone(); // bike-local (F17)
  const body = new THREE.Group(); // pivot at the saddle; leans and pitches
  body.name = 'pelicanBody';
  body.position.copy(seatPos);
  group.add(body);

  const bodyCentre = new THREE.Vector3(0, 0.17, 0.04);
  const onBody = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(X, BODY_PITCH).add(bodyCentre);

  const torso = new THREE.Mesh(bodyGeometry(), mat.plumage);
  torso.name = 'pelicanTorso';
  torso.position.copy(bodyCentre);
  body.add(torso);
  rims.push(addRim(torso, rimMat));

  const featherGeo = featherGeometry();

  // Tail fan.
  const tailCount = 14;
  const tail = new THREE.InstancedMesh(featherGeo, mat.feather, tailCount);
  tail.name = 'tail';
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const base = onBody(0, -0.02, -0.4);
    for (let i = 0; i < tailCount; i++) {
      const f = i / (tailCount - 1) - 0.5;
      e.set(-Math.PI / 2 - BODY_PITCH * 0.4 - 0.25, f * 1.1, 0, 'YXZ');
      q.setFromEuler(e);
      m.compose(base.clone().add(new THREE.Vector3(f * 0.08, Math.abs(f) * -0.01, 0)), q, new THREE.Vector3(0.05, 0.16 - 0.03 * Math.abs(f), 0.16));
      // Feather +Y → tail direction (back and down); lay flat: rotate so width spans X.
      m.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
      tail.setMatrixAt(i, m);
      tail.setColorAt(i, new THREE.Color(i % 2 ? '#e9e4de' : '#f6f2ee'));
    }
  }
  body.add(tail);

  // ---- Neck: skinned tube on bone-like segments ----
  const neckRoot = new THREE.Group();
  neckRoot.position.copy(onBody(0, 0.1, 0.27));
  body.add(neckRoot);
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, -0.03), new THREE.Vector3(0, 0.09, -0.04), new THREE.Vector3(0, 0.18, -0.03),
    new THREE.Vector3(0, 0.25, 0.02), new THREE.Vector3(0, 0.29, 0.09),
  ], false, 'centripetal');
  const TS = 72, RS = 28, R0 = 0.05;
  const neckGeo = new THREE.TubeGeometry(neckCurve, TS, R0, RS, false);
  const NB = 5;
  {
    const p = neckGeo.attributes.position;
    const skinIndex = new Uint16Array(p.count * 4);
    const skinWeight = new Float32Array(p.count * 4);
    const c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i <= TS; i++) {
      const u = i / TS;
      neckCurve.getPointAt(u, c);
      const r = 0.078 - 0.05 * smooth(0, 0.45, u) + 0.012 * smooth(0.7, 1, u);
      const f = u * (NB - 1);
      const k = Math.min(Math.floor(f), NB - 2);
      const w = f - k;
      for (let j = 0; j <= RS; j++) {
        const id = i * (RS + 1) + j;
        v.fromBufferAttribute(p, id).sub(c).multiplyScalar(r / R0);
        // Slight front-back flattening.
        v.z *= 0.9;
        p.setXYZ(id, c.x + v.x, c.y + v.y, c.z + v.z);
        skinIndex.set([k, k + 1, 0, 0], id * 4);
        skinWeight.set([1 - w, w, 0, 0], id * 4);
      }
    }
    neckGeo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    neckGeo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    neckGeo.computeVertexNormals();
  }
  const neckBones = [];
  for (let i = 0; i < NB; i++) {
    const b = new THREE.Bone();
    b.name = 'neck' + i;
    const pt = neckCurve.getPointAt(i / (NB - 1));
    if (i === 0) b.position.copy(pt);
    else b.position.copy(pt).sub(neckCurve.getPointAt((i - 1) / (NB - 1)));
    if (i > 0) neckBones[i - 1].add(b);
    neckBones.push(b);
  }
  const neck = new THREE.SkinnedMesh(neckGeo, mat.plumage);
  neck.name = 'pelicanNeck';
  neck.frustumCulled = false;
  neck.add(neckBones[0]);
  neck.bind(new THREE.Skeleton(neckBones));
  neckRoot.add(neck);
  rims.push(addRim(neck, rimMat));

  // ---- Head ----
  const head = new THREE.Group();
  head.name = 'pelicanHead';
  head.position.set(0, 0.025, 0.035);
  neckBones[NB - 1].add(head);
  const skull = new THREE.Mesh(headGeometry(), mat.plumage);
  skull.name = 'pelicanSkull';
  head.add(skull);
  rims.push(addRim(skull, rimMat));

  // Eyes: sclera + iris + pupil + clearcoat cornea, pink orbital ring.
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(s * 0.04, 0.012, 0.035);
    eye.quaternion.setFromUnitVectors(Z, new THREE.Vector3(s, 0.1, 0.45).normalize()); // local +Z points out of the head
    head.add(eye);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0035, 10, 32), mat.eyeRing);
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 32, 24), mat.sclera);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 32, 24), mat.iris);
    iris.position.z = 0.0052;
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0036, 20, 16), mat.pupil);
    pupil.position.z = 0.0092;
    const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.0122, 32, 24), mat.cornea);
    cornea.position.z = 0.0008;
    eye.add(ring, sclera, iris, pupil, cornea);
  }

  // Beak: upper + lower tapered extrusions; pouch below the lower one.
  const BEAK_LEN = 0.36;
  const beak = new THREE.Group();
  beak.name = 'beak';
  beak.position.set(0, -0.006, 0.055);
  beak.rotation.x = 0.38;
  head.add(beak);
  const upper = new THREE.Mesh(beakPart(0.024, 0.014, BEAK_LEN, true), mat.beak);
  const lower = new THREE.Mesh(beakPart(0.021, 0.005, BEAK_LEN * 0.95, false), mat.beak);
  lower.position.y = -0.004;
  beak.add(upper, lower);
  const pouch = createPouch(BEAK_LEN * 0.92, 0.025, mat.pouch);
  pouch.mesh.position.set(0, -0.006, 0.004);
  beak.add(pouch.mesh);

  // ---- Wings: shoulder → elbow → wrist bones, instanced feathers ----
  const R = rng(0x9e1c);
  const wings = [];
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const shoulder = new THREE.Group();
    shoulder.name = 'shoulder' + side;
    shoulder.position.copy(onBody(sx * 0.15, 0.08, 0.18));
    body.add(shoulder);
    const elbow = new THREE.Group();
    elbow.name = 'elbow' + side;
    elbow.position.y = UPPER_ARM;
    shoulder.add(elbow);
    const wrist = new THREE.Group();
    wrist.name = 'wrist' + side;
    wrist.position.y = FOREARM;
    elbow.add(wrist);
    const hand = new THREE.Group(); // aimed independently (folded back / opened for balance)
    hand.name = 'hand' + side;
    wrist.add(hand);
    shoulder.add(new THREE.Mesh(taperedLimb(0.05, 0.036, UPPER_ARM), mat.plumage));
    elbow.add(new THREE.Mesh(new THREE.SphereGeometry(0.036, 20, 14), mat.plumage));
    elbow.add(new THREE.Mesh(taperedLimb(0.036, 0.026, FOREARM), mat.plumage));
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 16).scale(1, 1.3, 1.1), mat.plumage);
    wrist.add(fist);
    hand.add(new THREE.Mesh(taperedLimb(0.026, 0.012, HAND, 12), mat.plumage));

    // Feather layout: [bone, t along bone, length, width, sweep θ, layer, colour].
    const defs = [];
    const C = { white: '#f7f3ee', grey: '#d8d3cf', mid: '#a8a29d', dark: '#3a3633', black: '#1b1918' };
    const add = (bone, n, t0, t1, len0, len1, width, th0, th1, layer, col) => {
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : i / (n - 1);
        defs.push({ bone, t: THREE.MathUtils.lerp(t0, t1, f), len: THREE.MathUtils.lerp(len0, len1, f) * (0.94 + 0.12 * R()),
          width, th: THREE.MathUtils.lerp(th0, th1, f) + (R() - 0.5) * 0.08, layer, col });
      }
    };
    // Upper arm: tertials + three covert rows.
    add(0, 14, 0.1, 0.98, 0.24, 0.2, 0.055, 2.0, 1.75, 0, C.grey);
    add(0, 18, 0.05, 1.0, 0.15, 0.13, 0.045, 1.95, 1.8, 1, C.white);
    add(0, 18, 0.05, 1.0, 0.1, 0.09, 0.04, 1.9, 1.8, 2, C.white);
    add(0, 18, 0.05, 1.0, 0.06, 0.055, 0.035, 1.85, 1.75, 3, C.white);
    // Forearm: secondaries + three covert rows.
    add(1, 26, 0.0, 1.0, 0.18, 0.16, 0.055, 1.7, 1.6, 0, C.mid);
    add(1, 24, 0.0, 1.0, 0.16, 0.14, 0.045, 1.8, 1.55, 1, C.grey);
    add(1, 24, 0.0, 1.0, 0.1, 0.09, 0.04, 1.75, 1.55, 2, C.white);
    add(1, 24, 0.0, 1.0, 0.06, 0.05, 0.035, 1.7, 1.5, 3, C.white);
    // Hand: primaries + two primary-covert rows + alula.
    add(2, 12, 0.0, 1.0, 0.2, 0.26, 0.05, 1.2, 0.35, 0, C.dark);
    add(2, 12, 0.0, 1.0, 0.12, 0.14, 0.042, 1.15, 0.45, 1, C.mid);
    add(2, 12, 0.0, 1.0, 0.08, 0.09, 0.036, 1.1, 0.5, 2, C.grey);
    add(2, 4, 0.0, 0.15, 0.08, 0.06, 0.03, 0.6, 0.4, 3, C.white);
    const boneLen = [UPPER_ARM, FOREARM, HAND];
    const inst = new THREE.InstancedMesh(featherGeo, mat.feather, defs.length);
    inst.name = 'feathers' + side;
    inst.frustumCulled = false;
    inst.castShadow = true;
    const local = defs.map((d) => {
      const rot = new THREE.Matrix4().makeRotationX(d.th);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(d.width, d.len, d.len));
      return { rs: rot.multiply(m), pos: new THREE.Vector3(0.007 * d.layer + 0.004, d.t * boneLen[d.bone], 0.006 * d.layer), bone: d.bone };
    });
    defs.forEach((d, i) => inst.setColorAt(i, new THREE.Color(d.col)));
    group.add(inst);
    wings.push({ side, sx, shoulder, elbow, wrist, hand, inst, local, bones: [shoulder, elbow, hand], grip: side === 'L' ? bike.gripL : bike.gripR });
  }

  // ---- Legs: thigh → shin → foot ----
  const legs = [];
  const { web } = footGeometry();
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    const hip = new THREE.Group();
    hip.name = 'hip' + side;
    hip.position.set(sx * 0.085, 0.05, 0.02);
    body.add(hip);
    const thigh = new THREE.Group(); thigh.name = 'thigh' + side;
    hip.add(thigh);
    const shin = new THREE.Group(); shin.name = 'shin' + side;
    thigh.add(shin);
    const foot = new THREE.Group(); foot.name = 'foot' + side;
    shin.add(foot);
    legs.push({ side, sx, hip, thigh, shin, foot });
  }
  // Leg lengths from the real crank circle: longest hip→ankle reach + 4 % margin.
  let maxReach = 0;
  {
    const hipL = seatPos.clone().add(legs[0].hip.position);
    const pc = bike.pedalCentre ?? new THREE.Vector3(0, 0.27, -0.09);
    const cl = bike.crankLength ?? 0.17;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const t = new THREE.Vector3(0.115, pc.y + cl * Math.sin(a) + PEDAL_TOP + FOOT_H, pc.z + cl * Math.cos(a) - ANKLE_BACK);
      maxReach = Math.max(maxReach, t.distanceTo(hipL));
    }
  }
  const LEG = maxReach * 1.04;
  const THIGH = LEG * 0.47, SHIN = LEG * 0.53;
  for (const leg of legs) {
    leg.thigh.add(new THREE.Mesh(taperedLimb(0.062, 0.036, THIGH, 20), mat.plumage));
    leg.thigh.add(new THREE.Mesh(new THREE.SphereGeometry(0.062, 24, 16), mat.plumage));
    leg.shin.position.y = THIGH;
    leg.shin.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 14), mat.skin));
    leg.shin.add(new THREE.Mesh(taperedLimb(0.026, 0.019, SHIN, 14), mat.skin));
    leg.foot.position.y = SHIN;
    leg.foot.add(new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), mat.skin));
    const tars = new THREE.Mesh(taperedLimb(0.018, 0.014, FOOT_H - 0.004, 10), mat.skin);
    tars.rotation.x = Math.PI; // points down from the ankle to the sole
    leg.foot.add(tars);
    leg.foot.add(new THREE.Mesh(web, mat.web));
    // Toes: thin tapered digits along the web edges.
    for (const [a, l] of [[-0.42, 0.105], [-0.12, 0.125], [0.18, 0.115], [0.46, 0.07]]) {
      const toe = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, l, 8).rotateX(Math.PI / 2).translate(0, 0, l / 2), mat.skin);
      toe.position.y = -FOOT_H + 0.007;
      toe.rotation.y = a;
      leg.foot.add(toe);
    }
  }

  group.traverse((o) => {
    if (o.isMesh && !o.name.endsWith('Rim')) { o.castShadow = true; o.receiveShadow = true; }
  });

  // ---- State / update ----
  let steerS = 0;
  let speedS = 0;
  let ikMax = 0;
  let ikFrames = 0;
  let logged = false;
  const bikeQ = new THREE.Quaternion(), rootInv = new THREE.Matrix4(), rel = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  const H = new THREE.Vector3(), T = new THREE.Vector3(), K = new THREE.Vector3(), E = new THREE.Vector3(), V = new THREE.Vector3();
  const fwd = new THREE.Vector3(), up = new THREE.Vector3(), pole = new THREE.Vector3(), hint = new THREE.Vector3(), dir = new THREE.Vector3();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion();
  const boneRel = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()];
  const xAxis = new THREE.Vector3();

  function syncToBike() {
    if (group.parent === bike.group) return;
    bike.group.updateWorldMatrix(true, false);
    bike.group.matrixWorld.decompose(group.position, group.quaternion, group.scale);
  }

  const toWorldDir = (x, y, z, out) => out.set(x, y, z).applyQuaternion(bikeQ).normalize();

  function update(dt, { speed = 0, steer = 0, time = 0 } = {}, track = true) {
    syncToBike();
    const k = 1 - Math.exp(-dt * 4);
    steerS += (THREE.MathUtils.clamp(steer, -1, 1) - steerS) * k;
    speedS += (speed - speedS) * k;
    const crank = bike.crankAngle ?? 0;
    const sp = THREE.MathUtils.clamp(speedS / 12, 0, 1);

    // Body leans into the turn (steer > 0 = right = -X) and rocks with the pedal stroke.
    body.rotation.set(0.05 * sp + 0.012 * Math.sin(2 * crank), 0.04 * steerS, 0.16 * steerS + 0.015 * Math.sin(crank));
    // Head bob: twice per crank turn, plus speed-scaled forward pitch.
    const bob = Math.sin(2 * crank) * (0.03 + 0.05 * sp);
    for (let i = 1; i < NB; i++) neckBones[i].rotation.x = bob * 0.35 + 0.05 * sp;
    neckBones[0].rotation.z = -0.1 * steerS;
    head.rotation.set(-bob * 0.6 - 0.08 * sp, 0.12 * steerS, 0);
    // Pouch jiggle: lags the head bob, sways with steer.
    pouch.shape(0.12 * Math.sin(2 * crank - 0.9) * (0.4 + sp) + 0.04 * Math.sin(time * 9.3), -0.35 * steerS + 0.08 * Math.sin(time * 6.1));

    bike.group.updateWorldMatrix(true, true);
    if (group.parent !== bike.group) group.updateMatrixWorld(true);
    bike.group.getWorldQuaternion(bikeQ);
    toWorldDir(0, 0, 1, fwd);
    toWorldDir(0, 1, 0, up);

    // Legs: hip → ankle target above the pedal (knee pole forward, a bit outward).
    for (const leg of legs) {
      leg.hip.getWorldPosition(H);
      bike.getPedalWorld(leg.side, T);
      T.addScaledVector(up, PEDAL_TOP + FOOT_H).addScaledVector(fwd, -ANKLE_BACK);
      toWorldDir(leg.sx * 0.18, 0.1, 1, pole);
      solveTwoBone(H, T, THIGH, SHIN, pole, K, E);
      leg.hip.getWorldQuaternion(qp);
      basisQuat(dir.subVectors(K, H), fwd, qa);
      setWorldQuat(leg.thigh, qa, qp);
      basisQuat(dir.subVectors(E, K), fwd, qb);
      setWorldQuat(leg.shin, qb, qa);
      // Foot level with the pedal (pedals stay level in bike space), toes forward.
      setWorldQuat(leg.foot, bikeQ, qb);
      leg.target = (leg.target ?? new THREE.Vector3()).copy(T);
    }

    // Wings: wrist on the grip (elbow out and up); hand folds back, opens on the outside of a turn.
    for (const w of wings) {
      w.shoulder.getWorldPosition(H);
      w.grip.getWorldPosition(T);
      T.addScaledVector(up, 0.025);
      toWorldDir(w.sx * 1.0, 0.55, -0.35, pole);
      solveTwoBone(H, T, UPPER_ARM, FOREARM, pole, K, E);
      toWorldDir(0, -1, -0.35, hint);
      w.shoulder.parent.getWorldQuaternion(qp);
      basisQuat(dir.subVectors(K, H), hint, qa);
      setWorldQuat(w.shoulder, qa, qp);
      basisQuat(dir.subVectors(E, K), hint, qb);
      setWorldQuat(w.elbow, qb, qa);
      w.wrist.quaternion.identity();
      const open = THREE.MathUtils.clamp(w.sx * steerS, 0, 1) * 0.9 + 0.08 * sp;
      V.set(w.sx * 0.35, 0.25, -1).normalize().lerp(new THREE.Vector3(w.sx, 0.35, -0.3).normalize(), open);
      toWorldDir(V.x, V.y, V.z, dir);
      toWorldDir(0, -1, 0, hint);
      basisQuat(dir, hint, qa);
      setWorldQuat(w.hand, qa, qb);
    }

    group.updateMatrixWorld(true);

    // Instanced feathers follow their bones (instance matrices are in group space).
    rootInv.copy(group.matrixWorld).invert();
    for (const w of wings) {
      for (let b = 0; b < 3; b++) boneRel[b].multiplyMatrices(rootInv, w.bones[b].matrixWorld);
      for (let i = 0; i < w.local.length; i++) {
        const L = w.local[i];
        const br = boneRel[L.bone];
        xAxis.setFromMatrixColumn(br, 0);
        const sgn = xAxis.x * w.sx >= 0 ? 1 : -1; // layers stack outward
        tmp.copy(L.rs).setPosition(L.pos.x * sgn, L.pos.y, L.pos.z);
        rel.multiplyMatrices(br, tmp);
        w.inst.setMatrixAt(i, rel);
      }
      w.inst.instanceMatrix.needsUpdate = true;
    }

    // IK error: real ankle position from the bone chain vs. the target.
    if (track) {
      for (const leg of legs) {
        leg.foot.getWorldPosition(E);
        ikMax = Math.max(ikMax, E.distanceTo(leg.target));
      }
      if (++ikFrames === 5 && !logged) {
        logged = true;
        console.log(`pelican IK max deviation ${(ikMax * 100).toFixed(3)} cm over ${ikFrames} frames (leg ${LEG.toFixed(3)} m)`);
      }
    }
  }

  update(0, {}, false);

  return {
    group, update,
    get ikMaxError() { return ikMax; },
    rimMaterial: rimMat,
    rims,
  };
}
