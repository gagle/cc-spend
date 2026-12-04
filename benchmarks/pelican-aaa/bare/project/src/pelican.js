// Procedural pelican rider: sculpted body, S-neck, beak with throat pouch, eyes, instanced feathers,
// IK legs that pedal, head bob, balancing wings and a fresnel rim-light overlay.
// Built in bicycle space (+z forward, +y up, +x left) and parented to the bicycle.
import * as THREE from 'three';
import { shader } from './shaders.js';
import { ellipticTube, unitCylinder, placeBetween, cylinderBetween } from './geometry.js';
import { mulberry32 } from './noise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const THIGH = 0.4;
const SHANK = 0.42;

// Unit feather: base at the origin, extends 1 along -z, width 1 along x, gentle droop.
function featherGeometry() {
  const shape = new THREE.Shape();
  const N = 14;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.7) * (1 - 0.35 * t);
    pts.push([w, t]);
  }
  shape.moveTo(0, 0);
  for (const [w, t] of pts) shape.lineTo(w, t);
  shape.lineTo(0, 1);
  for (let i = pts.length - 1; i >= 0; i--) shape.lineTo(-pts[i][0] * 0.85, pts[i][1]);
  shape.lineTo(0, 0);
  const geo = new THREE.ShapeGeometry(shape, 1);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setXYZ(i, x, -0.08 * y * y + Math.abs(x) * 0.05, -y);
    const rachis = 1 - 0.3 * Math.exp(-Math.pow(x / 0.05, 2));
    const edge = 0.9 + 0.1 * (1 - Math.abs(x) * 2);
    const c = rachis * edge * (0.92 + 0.08 * y);
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = c;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function webbedFootGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.016, -0.03);
  s.lineTo(-0.062, 0.082);
  s.quadraticCurveTo(-0.035, 0.07, -0.028, 0.058);
  s.lineTo(0, 0.108);
  s.lineTo(0.028, 0.058);
  s.quadraticCurveTo(0.035, 0.07, 0.062, 0.082);
  s.lineTo(0.016, -0.03);
  s.quadraticCurveTo(0, -0.045, -0.016, -0.03);
  const web = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 8 });
  web.rotateX(Math.PI / 2);
  web.translate(0, 0.012, 0);
  const parts = [web];
  for (const [x, z] of [[-0.062, 0.082], [0, 0.108], [0.062, 0.082]]) {
    parts.push(cylinderBetween(V(0, 0.012, -0.025), V(x, 0.01, z), 0.009, 0.006, 8).toNonIndexed());
    const claw = new THREE.ConeGeometry(0.005, 0.016, 6);
    claw.rotateX(Math.PI / 2);
    claw.translate(x * 1.08, 0.008, z + 0.01);
    parts.push(claw.toNonIndexed());
  }
  return mergeGeometries(parts.map((g) => {
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  }));
}

export class Pelican {
  constructor(sky) {
    this.group = new THREE.Group();
    this.group.name = 'pelican';
    this.rng = mulberry32(31);
    this.time = 0;
    this.blinkTimer = 2;
    this.rimTargets = [];

    this.mats = {
      plumage: new THREE.MeshPhysicalMaterial({ color: 0xf4f1ea, roughness: 0.82, sheen: 0.8, sheenRoughness: 0.6, sheenColor: 0xffffff }),
      feather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }),
      beak: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.4 }),
      pouch: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, sheen: 0.4, sheenColor: 0xffb090, side: THREE.DoubleSide }),
      leg: new THREE.MeshStandardMaterial({ color: 0xe8822e, roughness: 0.62 }),
      eye: new THREE.MeshPhysicalMaterial({ color: 0xf3e6a0, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 }),
      pupil: new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.05, clearcoat: 1 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xf0a23a, roughness: 0.5 }),
    };
    this.rimMaterial = new THREE.ShaderMaterial({
      vertexShader: shader('rim.vert.glsl'),
      fragmentShader: shader('rim.frag.glsl'),
      uniforms: {
        uRimColor: { value: new THREE.Color(1, 0.95, 0.85) },
        uRimPower: { value: 3.5 },
        uRimStrength: { value: 0.9 },
        uLightDir: sky.shared.uLightDir,
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      side: THREE.FrontSide,
    });
    this.sky = sky;
    this.featherGeo = featherGeometry();

    this.buildBody();
    this.buildNeckAndHead();
    this.wings = [this.buildWing(1), this.buildWing(-1)];
    this.buildLegs();
    this.addRimOverlays();

    this.group.traverse((o) => {
      if (o.isMesh && !o.userData.isRim) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._knee = new THREE.Vector3();
    this._pr = new THREE.Vector3();
    this._pl = new THREE.Vector3();
  }

  buildBody() {
    this.body = new THREE.Group();
    this.bodyBase = V(0, 1.14, -0.17);
    this.body.position.copy(this.bodyBase);
    this.body.rotation.x = -0.6;
    this.group.add(this.body);

    const geo = new THREE.SphereGeometry(1, 72, 54);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const taper = z < 0 ? 1 - 0.38 * z * z : 1 - 0.18 * z * z;
      let X = x * 0.22 * taper;
      let Y = y * 0.23 * taper;
      let Z = z * 0.4;
      if (y < 0) Y -= 0.035 * (1 - z * z) * -y; // belly
      if (z < -0.55) Z -= 0.12 * (-z - 0.55); // tail taper
      if (z > 0.4 && y > 0) Y += 0.03 * (z - 0.4) * y; // shoulders into neck
      pos.setXYZ(i, X, Y, Z);
    }
    geo.computeVertexNormals();
    this.bodyMesh = new THREE.Mesh(geo, this.mats.plumage);
    this.body.add(this.bodyMesh);
    this.rimTargets.push(this.bodyMesh);

    // Contour feathers scattered over the body surface, aligned to flow backward.
    const count = 560;
    const feathers = new THREE.InstancedMesh(this.featherGeo, this.mats.feather, count + 14);
    const n = new THREE.Vector3(), p = new THREE.Vector3(), d = new THREE.Vector3(), xAxis = new THREE.Vector3();
    const m = new THREE.Matrix4(), s = new THREE.Matrix4();
    const nAttr = geo.attributes.normal;
    const col = new THREE.Color();
    let k = 0;
    for (let i = 0; i < count; i++) {
      const vi = Math.floor(this.rng() * pos.count);
      p.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
      n.set(nAttr.getX(vi), nAttr.getY(vi), nAttr.getZ(vi)).normalize();
      if (p.z > 0.34 && p.y > 0.05) continue; // leave the neck base clean
      d.set(0, -0.35, -1).addScaledVector(n, -n.dot(d.set(0, -0.35, -1))).normalize();
      if (d.lengthSq() < 1e-4) continue;
      const zAxis = d.clone().negate();
      xAxis.crossVectors(n, zAxis).normalize();
      const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis);
      m.makeBasis(xAxis, yAxis, zAxis);
      const len = 0.06 + this.rng() * 0.04;
      s.makeScale(len * 0.75, len, len);
      m.multiply(s);
      m.setPosition(p.addScaledVector(n, 0.002));
      feathers.setMatrixAt(k, m);
      const cream = p.z > 0.15 && p.y < 0 ? 0.6 : 0;
      col.setRGB(0.97, 0.95 - cream * 0.05, 0.9 - cream * 0.2).multiplyScalar(0.9 + this.rng() * 0.1);
      feathers.setColorAt(k, col);
      k++;
    }
    // Tail fan.
    for (let i = 0; i < 14; i++) {
      const a = (i / 13 - 0.5) * 1.1;
      const e = new THREE.Euler(0.25, a, 0, 'YXZ');
      m.makeRotationFromEuler(e);
      s.makeScale(0.06, 0.17, 0.17);
      m.multiply(s);
      m.setPosition(a * 0.05, 0.03, -0.43);
      feathers.setMatrixAt(k, m);
      feathers.setColorAt(k, col.setRGB(0.95, 0.94, 0.9));
      k++;
    }
    feathers.count = k;
    feathers.instanceMatrix.needsUpdate = true;
    feathers.instanceColor.needsUpdate = true;
    feathers.frustumCulled = false;
    this.body.add(feathers);
  }

  buildNeckAndHead() {
    this.neckBase = [V(0, 1.33, 0.0), V(0, 1.5, -0.04), V(0, 1.62, 0.04), V(0, 1.68, 0.15)];
    this.neckCurve = new THREE.CatmullRomCurve3(this.neckBase.map((v) => v.clone()));
    this.neckGeo = ellipticTube(this.neckCurve, {
      tubular: 40,
      radial: 20,
      rx: (t) => 0.075 - 0.032 * t + 0.02 * Math.max(0, 0.15 - t) * 6,
      ry: (t) => 0.08 - 0.035 * t,
      side: V(1, 0, 0),
    });
    this.neckMesh = new THREE.Mesh(this.neckGeo, this.mats.plumage);
    this.group.add(this.neckMesh);
    this.rimTargets.push(this.neckMesh);

    this.head = new THREE.Group();
    this.head.position.copy(this.neckBase[3]);
    this.group.add(this.head);

    const hg = new THREE.SphereGeometry(1, 48, 36);
    const hp = hg.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      // Flat forehead sloping into the beak, small crest at the back.
      let Y = y * 0.075 - Math.max(0, z) * 0.02 * (y > 0 ? 1 : 0);
      if (z < -0.3 && y > 0.4) Y += 0.012 * (y - 0.4) * (-z - 0.3) * 4;
      hp.setXYZ(i, x * 0.066 * (1 - Math.max(0, z) * 0.25), Y, z * 0.1 + 0.02);
    }
    hg.computeVertexNormals();
    const headMesh = new THREE.Mesh(hg, this.mats.plumage);
    this.head.add(headMesh);
    this.rimTargets.push(headMesh);

    // Upper mandible with a hooked tip.
    const beakCurve = new THREE.CatmullRomCurve3([V(0, -0.002, 0.075), V(0, -0.025, 0.28), V(0, -0.05, 0.46), V(0, -0.068, 0.505), V(0, -0.085, 0.51)]);
    const beakGeo = ellipticTube(beakCurve, {
      tubular: 60,
      radial: 18,
      rx: (t) => 0.03 * (1 - 0.45 * t) + 0.004 - (t > 0.9 ? (t - 0.9) * 0.08 : 0),
      ry: (t) => 0.013 * (1 - 0.35 * t) + 0.004 + (t > 0.85 ? (t - 0.85) * 0.03 : 0),
      side: V(1, 0, 0),
      color: (t, phi, c) => {
        const top = Math.max(0, Math.sin(phi));
        c.setRGB(0.98, 0.72 - t * 0.22, 0.38 - t * 0.2);
        if (t > 0.9) c.setRGB(0.92, 0.35, 0.15);
        c.multiplyScalar(0.9 + top * 0.12);
        // Central ridge (culmen) slightly paler.
        if (Math.abs(Math.cos(phi)) < 0.2 && top > 0.5) c.multiplyScalar(1.08);
      },
    });
    const beak = new THREE.Mesh(beakGeo, this.mats.beak);
    this.head.add(beak);
    this.rimTargets.push(beak);

    // Lower mandible and throat pouch.
    const pouchCurve = new THREE.CatmullRomCurve3([V(0, -0.022, 0.06), V(0, -0.042, 0.26), V(0, -0.062, 0.45), V(0, -0.072, 0.49)]);
    const pouchGeo = ellipticTube(pouchCurve, {
      tubular: 50,
      radial: 22,
      rx: (t) => 0.027 * (1 - 0.5 * t) + 0.006,
      ry: (t) => 0.01 + 0.05 * Math.sin(Math.PI * Math.min(1, t * 1.1)) * (1 - 0.35 * t),
      offY: (t) => -(0.05 * Math.sin(Math.PI * Math.min(1, t * 1.1)) * (1 - 0.35 * t)) * 0.8,
      side: V(1, 0, 0),
      color: (t, phi, c) => {
        const top = Math.sin(phi);
        if (top > 0.7) c.setRGB(0.98, 0.62, 0.25);
        else c.setRGB(0.96, 0.6 + top * 0.08, 0.42).multiplyScalar(0.92 + 0.08 * top);
      },
    });
    this.pouch = new THREE.Mesh(pouchGeo, this.mats.pouch);
    this.head.add(this.pouch);
    this.rimTargets.push(this.pouch);

    // Eyes with orange eye-ring.
    this.eyes = [];
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(0.052 * s, 0.022, 0.06);
      this.head.add(eye);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.014, 24, 16), this.mats.eye);
      eye.add(ball);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 16, 12), this.mats.pupil);
      pupil.position.set(0.009 * s, 0.001, 0.004);
      eye.add(pupil);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0045, 8, 24), this.mats.skin);
      ring.rotation.y = Math.PI / 2;
      ring.position.x = 0.002 * s;
      eye.add(ring);
      this.eyes.push(eye);
    }
  }

  // side: +1 builds the left wing, -1 the mirrored right wing.
  buildWing(side) {
    const root = new THREE.Group();
    root.scale.x = side;
    this.group.add(root);
    const wing = { root, side };

    const shoulder = new THREE.Group();
    shoulder.position.set(0.17, 1.3, -0.11);
    shoulder.rotation.order = 'YZX';
    root.add(shoulder);
    const elbow = new THREE.Group();
    elbow.position.x = 0.26;
    elbow.rotation.order = 'YZX';
    shoulder.add(elbow);
    const wrist = new THREE.Group();
    wrist.position.x = 0.3;
    wrist.rotation.order = 'YZX';
    elbow.add(wrist);
    Object.assign(wing, { shoulder, elbow, wrist });

    const boneGeo = (len, r0, r1) =>
      ellipticTube(new THREE.LineCurve3(V(-0.02, 0, 0), V(len + 0.02, 0, 0)), {
        tubular: 8,
        radial: 14,
        rx: (t) => r0 + (r1 - r0) * t,
        ry: (t) => (r0 + (r1 - r0) * t) * 0.45,
        offY: () => 0,
        side: V(0, 0, 1),
      });
    const segs = [
      { g: shoulder, len: 0.26, r0: 0.06, r1: 0.05 },
      { g: elbow, len: 0.3, r0: 0.05, r1: 0.032 },
      { g: wrist, len: 0.24, r0: 0.03, r1: 0.012 },
    ];
    for (const s of segs) {
      const m = new THREE.Mesh(boneGeo(s.len, s.r0, s.r1), this.mats.plumage);
      m.position.z = -s.r0 * 0.4;
      s.g.add(m);
      this.rimTargets.push(m);
    }

    const white = new THREE.Color(0.96, 0.95, 0.92);
    const black = new THREE.Color(0.06, 0.06, 0.07);
    const grey = new THREE.Color(0.2, 0.2, 0.22);
    const featherSet = (parent, list) => {
      const im = new THREE.InstancedMesh(this.featherGeo, this.mats.feather, list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
      list.forEach((f, i) => {
        e.set(f.pitch ?? 0.05, f.yaw, f.roll ?? 0);
        q.setFromEuler(e);
        m.compose(V(f.x, f.y ?? 0, f.z ?? 0), q, V(f.w, f.len, f.len));
        im.setMatrixAt(i, m);
        im.setColorAt(i, f.c);
      });
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      parent.add(im);
      this.rimTargets.push(im);
      return im;
    };

    const tertials = [], secondaries = [], primaries = [], coverts1 = [], coverts2 = [], coverts3 = [];
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      tertials.push({ x: 0.03 + t * 0.22, yaw: 0.28 - t * 0.2, len: 0.24 - t * 0.03, w: 0.075, c: white, y: -0.004 });
      coverts1.push({ x: 0.02 + t * 0.24, yaw: 0.12, len: 0.13, w: 0.06, c: white, y: 0.012, z: 0.005, pitch: 0.02 });
    }
    for (let i = 0; i < 15; i++) {
      const t = i / 14;
      secondaries.push({ x: t * 0.3, yaw: 0.05 - t * 0.12, len: 0.27, w: 0.07, c: t > 0.45 ? black : grey, y: -0.006 });
      coverts2.push({ x: t * 0.3, yaw: 0.02 - t * 0.1, len: 0.15, w: 0.06, c: white, y: 0.01, z: 0.004, pitch: 0.03 });
      coverts3.push({ x: t * 0.3, yaw: 0.0 - t * 0.08, len: 0.085, w: 0.05, c: white, y: 0.018, z: 0.01, pitch: 0.02 });
    }
    for (let i = 0; i < 11; i++) {
      const t = i / 10;
      primaries.push({ x: 0.01 + t * 0.22, yaw: -0.12 - t * 1.05, len: 0.3 + t * 0.12, w: 0.07 - t * 0.012, c: black, y: -0.008 + t * 0.004, roll: -0.05 * t });
    }
    const handCoverts = primaries.map((p) => ({ ...p, len: p.len * 0.42, c: white, y: 0.012, pitch: 0.03 }));
    featherSet(shoulder, tertials);
    featherSet(shoulder, coverts1);
    featherSet(elbow, secondaries);
    featherSet(elbow, coverts2);
    featherSet(elbow, coverts3);
    featherSet(wrist, primaries);
    featherSet(wrist, handCoverts);
    return wing;
  }

  buildLegs() {
    this.legs = [];
    const thighGeo = unitCylinder(0.034, 0.052, 16, 4);
    const shankGeo = unitCylinder(0.017, 0.022, 12, 2);
    const footGeo = webbedFootGeometry();
    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(thighGeo, this.mats.plumage);
      const shank = new THREE.Mesh(shankGeo, this.mats.leg);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 12), this.mats.plumage);
      const ankle = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 10), this.mats.leg);
      const foot = new THREE.Group();
      const footMesh = new THREE.Mesh(footGeo, this.mats.leg);
      foot.add(footMesh);
      this.group.add(thigh, shank, knee, ankle, foot);
      this.rimTargets.push(thigh);
      this.legs.push({ side, thigh, shank, knee, ankle, foot, hip: V(0.095 * side, 0.96, -0.2) });
    }
  }

  addRimOverlays() {
    for (const src of this.rimTargets) {
      let rim;
      if (src.isInstancedMesh) {
        rim = new THREE.InstancedMesh(src.geometry, this.rimMaterial, src.count);
        rim.instanceMatrix = src.instanceMatrix;
        rim.count = src.count;
      } else {
        rim = new THREE.Mesh(src.geometry, this.rimMaterial);
      }
      rim.frustumCulled = false;
      rim.castShadow = false;
      rim.receiveShadow = false;
      rim.userData.isRim = true;
      rim.renderOrder = 2;
      src.add(rim);
    }
  }

  // Analytic two-bone IK: hip -> knee -> ankle with a pole direction for the knee.
  solveIK(hip, target, pole, outKnee) {
    const d = this._a.subVectors(target, hip);
    let len = d.length();
    len = THREE.MathUtils.clamp(len, Math.abs(THIGH - SHANK) + 1e-3, THIGH + SHANK - 1e-3);
    d.normalize();
    const w = this._b.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const cosA = (THIGH * THIGH + len * len - SHANK * SHANK) / (2 * THIGH * len);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    outKnee.copy(hip).addScaledVector(d, THIGH * cosA).addScaledVector(w, THIGH * sinA);
    // Ankle on the reachable sphere.
    return target.clone().sub(hip).setLength(Math.min(target.distanceTo(hip), THIGH + SHANK - 1e-3)).add(hip);
  }

  update(dt, ctx) {
    this.time += dt;
    const { crank, speed, steer, lean, bike } = ctx;
    const k = Math.min(1, speed / 5);
    const phase = crank * 2;

    // Body rock with the pedal strokes and breathing.
    const breathe = Math.sin(this.time * 1.6) * 0.004;
    this.body.position.set(
      this.bodyBase.x,
      this.bodyBase.y + Math.sin(phase) * 0.008 * k + breathe,
      this.bodyBase.z,
    );
    this.body.rotation.z = Math.sin(crank) * 0.035 * k - lean * 0.15;
    this.body.rotation.x = -0.6 - Math.min(speed, 12) * 0.006;

    // Head bob, look into the turn, idle glances.
    const glance = Math.sin(this.time * 0.37) * Math.sin(this.time * 0.13) * 0.25 * (1 - k * 0.6);
    const bobY = Math.sin(phase) * 0.012 * k;
    const bobZ = Math.sin(phase + 0.8) * 0.018 * k;
    const yaw = steer * 0.9 + glance;
    const tip = this.neckBase[3];
    const nc = this.neckCurve.points;
    nc[3].set(tip.x + Math.sin(yaw) * 0.04, tip.y + bobY + breathe, tip.z + bobZ - (1 - Math.cos(yaw)) * 0.04);
    nc[2].set(this.neckBase[2].x + Math.sin(yaw) * 0.015, this.neckBase[2].y + bobY * 0.5, this.neckBase[2].z + bobZ * 0.4);
    nc[1].set(this.neckBase[1].x, this.neckBase[1].y + bobY * 0.2, this.neckBase[1].z);
    this.neckGeo.userData.update(this.neckCurve);
    this.head.position.copy(nc[3]);
    this.head.rotation.set(Math.sin(phase + 1.6) * 0.06 * k + 0.08, yaw, -lean * 0.4, 'YXZ');

    // Pouch jiggle.
    const jiggle = 1 + Math.sin(this.time * 11) * 0.04 * k + Math.sin(phase) * 0.03 * k;
    this.pouch.scale.set(1, jiggle, 1);

    // Blink.
    this.blinkTimer -= dt;
    let lid = 1;
    if (this.blinkTimer < 0.12) lid = Math.abs(this.blinkTimer / 0.06 - 1);
    if (this.blinkTimer < 0) this.blinkTimer = 2 + this.rng() * 4;
    for (const e of this.eyes) e.scale.y = Math.max(0.08, lid);

    // Wings balance: extend in turns, inner wing lifts, flutter at speed.
    const turn = THREE.MathUtils.clamp(Math.abs(lean) * 2.2 + Math.abs(steer) * 0.6, 0, 1);
    for (const w of this.wings) {
      const s = w.side; // +1 left, -1 right (mirrored)
      const inner = THREE.MathUtils.clamp(-lean * s * 3, -1, 1); // >0 when this wing is on the low side
      const spread = 0.55 + turn * 0.4;
      const flap = Math.sin(this.time * 7 + (s > 0 ? 0 : 0.7)) * (0.04 + 0.1 * turn) * (0.3 + k);
      w.shoulder.rotation.set(-0.32, 0.18 - spread * 0.2, -0.22 + inner * 0.35 + flap);
      w.elbow.rotation.set(-0.06, -0.22 * spread, 0.1 + flap * 0.6);
      w.wrist.rotation.set(-0.04, 0.12 + (1 - spread) * 0.45, -0.1 + flap * 0.8 - inner * 0.1);
    }

    // Legs: IK from hips to the pedals.
    bike.pedalPositions(this._pr, this._pl);
    const pedalTilt = Math.sin(bike.crankAngle) * 0.25;
    for (const leg of this.legs) {
      const pedal = leg.side < 0 ? this._pr : this._pl;
      const hip = leg.hip.clone();
      hip.y += Math.sin(phase) * 0.006 * k;
      leg.foot.position.set(pedal.x, pedal.y + 0.012, pedal.z + 0.005);
      leg.foot.rotation.set(pedalTilt, leg.side * 0.08, 0);
      leg.foot.updateMatrix();
      const heel = V(0, 0.035, -0.035).applyMatrix4(leg.foot.matrix);
      const pole = V(leg.side * 0.25, 0.1, 1);
      const ankle = this.solveIK(hip, heel, pole, this._knee);
      placeBetween(leg.thigh, hip, this._knee);
      placeBetween(leg.shank, this._knee, ankle);
      leg.knee.position.copy(this._knee);
      leg.ankle.position.copy(ankle);
    }

    // Rim colour follows the sky.
    const rc = this.rimMaterial.uniforms.uRimColor.value;
    rc.copy(this.sky.shared.uSkyHorizon.value).multiplyScalar(0.6).add(this.sky.shared.uLightColor.value.clone().multiplyScalar(0.12));
    this.rimMaterial.uniforms.uRimStrength.value = 0.35 + 0.3 * this.sky.dayFactor;
  }
}
