// Detailed procedural bicycle: tube frame, 36-spoke wheels, tyres, crankset, animated chain, steering.
// Local frame: +z forward, +y up, +x left. Origin on the ground between the wheels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cylinderBetween, gearGeometry } from './geometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const WHEEL_RADIUS = 0.34;
const SPOKES = 36;
const RING_TEETH = 40;
const COG_TEETH = 16;
const PITCH = 0.0127;
const CHAINLINE = -0.048;
const CRANK_LEN = 0.17;

// Curved mudguard shell around the X axis; angles in degrees (0 = front, 90 = top, 180 = back).
function mudguard(fromDeg, toDeg) {
  const a0 = THREE.MathUtils.degToRad(fromDeg), a1 = THREE.MathUtils.degToRad(toDeg);
  const g = new THREE.CylinderGeometry(WHEEL_RADIUS + 0.03, WHEEL_RADIUS + 0.03, 0.058, 8, 1, true, a0, a1 - a0);
  g.rotateZ(Math.PI / 2);
  return g;
}

export class Bicycle {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'bicycle';
    this.wheelAngle = 0;
    this.crankAngle = 0;
    this.steerAngle = 0;

    this.p = {
      rearAxle: V(0, WHEEL_RADIUS, -0.52),
      frontAxle: V(0, WHEEL_RADIUS, 0.585),
      bb: V(0, 0.29, -0.06),
      seatTop: V(0, 0.8, -0.235),
      headTop: V(0, 0.86, 0.36),
      headBottom: V(0, 0.72, 0.41),
      saddle: V(0, 0.925, -0.29),
    };

    this.materials = {
      paint: new THREE.MeshPhysicalMaterial({ color: 0x0e7c86, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xe8eaee, metalness: 1, roughness: 0.16 }),
      alu: new THREE.MeshStandardMaterial({ color: 0xb9bdc4, metalness: 0.9, roughness: 0.32 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x161616, metalness: 0, roughness: 0.92 }),
      black: new THREE.MeshStandardMaterial({ color: 0x22252a, metalness: 0.5, roughness: 0.45 }),
      leather: new THREE.MeshPhysicalMaterial({ color: 0x5b3a22, roughness: 0.5, sheen: 0.6, sheenColor: 0x9a6b44 }),
      chain: new THREE.MeshStandardMaterial({ color: 0x8b8e94, metalness: 1, roughness: 0.38 }),
      grip: new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.8 }),
    };

    this.buildFrame();
    this.buildFront();
    this.rearWheel = this.buildWheel();
    this.rearWheel.position.copy(this.p.rearAxle);
    this.group.add(this.rearWheel);
    this.buildDrivetrain();

    this.group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  mesh(geo, mat, parent = this.group) {
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  }

  buildFrame() {
    const { bb, seatTop, headTop, headBottom, rearAxle, saddle } = this.p;
    const paint = this.materials.paint;
    const tubes = [
      cylinderBetween(V(0, 0.78, -0.228), V(0, 0.835, 0.368), 0.016, 0.016, 16), // top tube
      cylinderBetween(bb, headBottom.clone().add(V(0, 0.02, -0.005)), 0.021, 0.019, 16), // down tube
      cylinderBetween(bb, seatTop, 0.018, 0.017, 16), // seat tube
      cylinderBetween(headTop.clone().add(V(0, 0.02, -0.007)), headBottom.clone().add(V(0, -0.02, 0.007)), 0.025, 0.025, 20), // head tube
    ];
    for (const s of [-1, 1]) {
      tubes.push(cylinderBetween(bb.clone().add(V(0.03 * s, 0, -0.02)), rearAxle.clone().add(V(0.066 * s, 0, 0)), 0.012, 0.009, 10));
      tubes.push(cylinderBetween(V(0.02 * s, 0.77, -0.24), rearAxle.clone().add(V(0.066 * s, 0.01, 0.005)), 0.01, 0.008, 10));
      // Dropouts.
      const d = new THREE.BoxGeometry(0.008, 0.04, 0.05);
      d.translate(rearAxle.x + 0.068 * s, rearAxle.y, rearAxle.z);
      tubes.push(d.index ? d.toNonIndexed() : d);
    }
    // Bottom bracket shell.
    const shell = new THREE.CylinderGeometry(0.024, 0.024, 0.08, 20);
    shell.rotateZ(Math.PI / 2);
    shell.translate(bb.x, bb.y, bb.z);
    tubes.push(shell);
    const merged = mergeGeometries(tubes.map((g) => (g.index ? g.toNonIndexed() : g)));
    this.mesh(merged, paint);

    // Seat post and saddle.
    this.mesh(cylinderBetween(seatTop, saddle.clone().add(V(0, -0.03, 0.015)), 0.0135, 0.0135, 14), this.materials.chrome);
    const sg = new THREE.SphereGeometry(1, 40, 20);
    const pos = sg.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const nose = THREE.MathUtils.smoothstep(z, -0.2, 1.0);
      const w = 0.085 * (1 - nose * 0.72);
      pos.setXYZ(i, x * w, y * 0.028 + (y > 0 ? 0.004 * (1 - x * x) : 0) - nose * 0.004, z * 0.14);
    }
    sg.computeVertexNormals();
    const saddleMesh = this.mesh(sg, this.materials.leather);
    saddleMesh.position.copy(saddle);
    // Saddle rails.
    for (const s of [-1, 1]) {
      this.mesh(cylinderBetween(V(0.025 * s, saddle.y - 0.03, saddle.z - 0.1), V(0.018 * s, saddle.y - 0.02, saddle.z + 0.1), 0.003, 0.003, 6), this.materials.chrome);
    }
    // Rear mudguard.
    this.mesh(mudguard(70, 200), this.materials.paint).position.copy(rearAxle);
  }

  buildFront() {
    const { headTop, headBottom, frontAxle } = this.p;
    const axis = new THREE.Vector3().subVectors(headBottom, headTop).normalize();
    this.steerPivot = new THREE.Group();
    this.steerPivot.position.copy(headTop);
    this.steerPivot.quaternion.setFromUnitVectors(V(0, -1, 0), axis);
    this.group.add(this.steerPivot);
    this.steer = new THREE.Group();
    this.steerPivot.add(this.steer);
    // Container that maps bike coordinates into the steering frame.
    const local = new THREE.Group();
    this.steerPivot.updateMatrix();
    const inv = this.steerPivot.matrix.clone().invert();
    inv.decompose(local.position, local.quaternion, local.scale);
    this.steer.add(local);

    // Fork: crown plus curved blades.
    const crown = headBottom.clone().addScaledVector(axis, 0.035);
    const forkGeos = [cylinderBetween(headTop.clone().addScaledVector(axis, -0.03), crown, 0.014, 0.014, 12)];
    const crownGeo = new THREE.BoxGeometry(0.11, 0.02, 0.035);
    crownGeo.translate(crown.x, crown.y, crown.z);
    forkGeos.push(crownGeo.toNonIndexed());
    for (const s of [-1, 1]) {
      const curve = new THREE.QuadraticBezierCurve3(
        crown.clone().add(V(0.045 * s, -0.005, 0)),
        crown.clone().addScaledVector(axis, 0.24).add(V(0.05 * s, 0, 0)),
        frontAxle.clone().add(V(0.05 * s, 0, 0)),
      );
      const g = new THREE.TubeGeometry(curve, 16, 0.011, 10, false);
      forkGeos.push(g.toNonIndexed());
    }
    const fork = mergeGeometries(forkGeos.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => {
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      return g;
    }));
    this.mesh(fork, this.materials.paint, local);

    // Stem and handlebar.
    const stemBase = headTop.clone().addScaledVector(axis, -0.09);
    const stemEnd = stemBase.clone().add(V(0, 0.03, 0.09));
    this.mesh(cylinderBetween(headTop.clone().addScaledVector(axis, 0.01), stemBase, 0.014, 0.014, 12), this.materials.chrome, local);
    this.mesh(cylinderBetween(stemBase, stemEnd, 0.013, 0.012, 12), this.materials.chrome, local);
    const bar = new THREE.CatmullRomCurve3([
      V(0.3, stemEnd.y + 0.04, stemEnd.z - 0.1),
      V(0.22, stemEnd.y + 0.03, stemEnd.z - 0.03),
      V(0.08, stemEnd.y, stemEnd.z),
      V(-0.08, stemEnd.y, stemEnd.z),
      V(-0.22, stemEnd.y + 0.03, stemEnd.z - 0.03),
      V(-0.3, stemEnd.y + 0.04, stemEnd.z - 0.1),
    ]);
    this.mesh(new THREE.TubeGeometry(bar, 48, 0.011, 10, false), this.materials.chrome, local);
    for (const s of [-1, 1]) {
      const a = V(0.3 * s, stemEnd.y + 0.04, stemEnd.z - 0.1);
      const b = V(0.24 * s, stemEnd.y + 0.032, stemEnd.z - 0.045);
      const dir = b.clone().sub(a).normalize();
      this.mesh(cylinderBetween(a.clone().addScaledVector(dir, -0.012), a.clone().addScaledVector(dir, 0.1), 0.017, 0.017, 14), this.materials.grip, local);
      // Brake lever.
      this.mesh(cylinderBetween(V(0.2 * s, stemEnd.y + 0.03, stemEnd.z - 0.02), V(0.27 * s, stemEnd.y + 0.0, stemEnd.z + 0.04), 0.005, 0.004, 6), this.materials.alu, local);
    }
    // Bell.
    const bell = this.mesh(new THREE.SphereGeometry(0.022, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), this.materials.chrome, local);
    bell.position.set(0.12, stemEnd.y + 0.025, stemEnd.z - 0.005);
    // Headlight.
    const lamp = this.mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.05, 20), this.materials.black, local);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.copy(crown).add(V(0, 0.03, 0.06));
    this.lampLens = this.mesh(new THREE.CircleGeometry(0.026, 20), new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xfff2d0, emissiveIntensity: 0 }), local);
    this.lampLens.position.copy(lamp.position).add(V(0, 0, 0.026));
    this.headlight = new THREE.SpotLight(0xfff0d0, 0, 30, 0.5, 0.5, 1.5);
    this.headlight.position.copy(frontAxle).add(V(0, 0.35, 0.45));
    this.headlight.target.position.copy(frontAxle).add(V(0, -0.3, 6));
    local.add(this.headlight, this.headlight.target);

    // Front mudguard.
    this.mesh(mudguard(-15, 115), this.materials.paint, local).position.copy(frontAxle);

    this.frontWheel = this.buildWheel();
    this.frontWheel.position.copy(frontAxle);
    local.add(this.frontWheel);
  }

  buildWheel() {
    const wheel = new THREE.Group();
    const R = WHEEL_RADIUS;
    // Tyre with tread blocks merged in.
    const tyre = new THREE.TorusGeometry(R - 0.02, 0.02, 16, 120);
    tyre.rotateY(Math.PI / 2);
    const treadParts = [tyre];
    const knob = new THREE.BoxGeometry(0.03, 0.004, 0.012);
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const k = knob.clone();
      k.translate(0, R + 0.0005, 0);
      k.rotateX(a);
      treadParts.push(k);
    }
    this.mesh(mergeGeometries(treadParts.map((g) => (g.index ? g.toNonIndexed() : g))), this.materials.rubber, wheel);

    // Rim with braking surface.
    const rim = new THREE.TorusGeometry(R - 0.035, 0.011, 10, 120);
    rim.scale(1, 1, 1.6);
    rim.rotateY(Math.PI / 2);
    this.mesh(rim, this.materials.alu, wheel);

    // Hub and flanges.
    const hub = new THREE.CylinderGeometry(0.018, 0.018, 0.11, 18);
    hub.rotateZ(Math.PI / 2);
    this.mesh(hub, this.materials.alu, wheel);
    for (const s of [-1, 1]) {
      const fl = new THREE.CylinderGeometry(0.03, 0.03, 0.006, 24);
      fl.rotateZ(Math.PI / 2);
      fl.translate(0.032 * s, 0, 0);
      this.mesh(fl, this.materials.alu, wheel);
    }

    // Spokes: cross-3 lacing, alternating flanges.
    const spokes = [];
    const rimR = R - 0.043;
    for (let i = 0; i < SPOKES; i++) {
      const a = (i / SPOKES) * Math.PI * 2;
      const side = i % 2 === 0 ? 1 : -1;
      const lead = (Math.floor(i / 2) % 2 === 0 ? 1 : -1) * ((3 * Math.PI * 2) / (SPOKES / 2));
      const ha = a + lead;
      const hubP = V(0.032 * side, Math.cos(ha) * 0.026, Math.sin(ha) * 0.026);
      const rimP = V(0.004 * side, Math.cos(a) * rimR, Math.sin(a) * rimR);
      spokes.push(cylinderBetween(hubP, rimP, 0.0012, 0.0012, 4));
      // Nipple.
      spokes.push(cylinderBetween(rimP.clone().multiplyScalar(0.96), rimP, 0.0025, 0.0025, 6));
    }
    this.mesh(mergeGeometries(spokes), this.materials.chrome, wheel);
    // Valve.
    const valve = this.mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 6), this.materials.chrome, wheel);
    valve.position.set(0, rimR - 0.01, 0);
    return wheel;
  }

  buildDrivetrain() {
    const { bb, rearAxle } = this.p;
    // Chainring (rotates with the crank).
    this.crank = new THREE.Group();
    this.crank.position.copy(bb);
    this.group.add(this.crank);
    const r1 = PITCH / (2 * Math.sin(Math.PI / RING_TEETH));
    const r2 = PITCH / (2 * Math.sin(Math.PI / COG_TEETH));
    const ring = this.mesh(gearGeometry(RING_TEETH, r1, 0.004, r1 - 0.012, 5), this.materials.alu, this.crank);
    ring.position.x = CHAINLINE;
    const spider = this.mesh(gearGeometry(5, 0.03, 0.006, 0, 0), this.materials.black, this.crank);
    spider.position.x = CHAINLINE + 0.004;
    const axle = new THREE.CylinderGeometry(0.01, 0.01, 0.16, 12);
    axle.rotateZ(Math.PI / 2);
    this.mesh(axle, this.materials.alu, this.crank);

    // Crank arms and pedals.
    this.pedals = [];
    for (const s of [-1, 1]) {
      const arm = new THREE.BoxGeometry(0.012, CRANK_LEN + 0.03, 0.026);
      arm.translate(0, -CRANK_LEN / 2, 0);
      const m = this.mesh(arm, this.materials.alu, this.crank);
      m.position.x = 0.078 * s;
      m.rotation.x = s > 0 ? Math.PI : 0; // left arm points opposite
      const pedalPivot = new THREE.Group();
      pedalPivot.position.set(0.078 * s, s > 0 ? CRANK_LEN : -CRANK_LEN, 0);
      this.crank.add(pedalPivot);
      const body = new THREE.Group();
      pedalPivot.add(body);
      const spindle = new THREE.CylinderGeometry(0.006, 0.006, 0.05, 8);
      spindle.rotateZ(Math.PI / 2);
      this.mesh(spindle, this.materials.chrome, body).position.x = 0.025 * s;
      const cage = new THREE.BoxGeometry(0.085, 0.018, 0.065);
      const c = this.mesh(cage, this.materials.black, body);
      c.position.x = 0.075 * s;
      for (const z of [-0.034, 0.034]) {
        const reflector = this.mesh(new THREE.BoxGeometry(0.05, 0.012, 0.004), new THREE.MeshStandardMaterial({ color: 0xff8c00, emissive: 0x401800, roughness: 0.3 }), body);
        reflector.position.set(0.075 * s, 0, z);
      }
      this.pedals.push({ side: s, pivot: pedalPivot, body });
    }

    // Rear cassette (static relative to the wheel, rotates with it).
    this.cassette = new THREE.Group();
    this.cassette.position.copy(rearAxle);
    this.group.add(this.cassette);
    const cogTeeth = [12, 14, 16, 18, 21, 24, 28];
    cogTeeth.forEach((t, i) => {
      const r = PITCH / (2 * Math.sin(Math.PI / t));
      const g = this.mesh(gearGeometry(t, r, 0.0022, 0.012, 0), this.materials.chrome, this.cassette);
      g.position.x = CHAINLINE + (i - 2) * 0.0045;
    });

    // Rear derailleur cage.
    const der = new THREE.Group();
    der.position.copy(rearAxle).add(V(CHAINLINE - 0.006, -0.07, 0.01));
    this.group.add(der);
    this.mesh(new THREE.BoxGeometry(0.01, 0.09, 0.025), this.materials.black, der).position.y = -0.01;
    for (const y of [0.02, -0.05]) {
      this.mesh(gearGeometry(11, 0.018, 0.004, 0.004, 0), this.materials.black, der).position.set(0.006, y, 0);
    }

    // Chain path: external tangents of chainring and active cog, in the YZ plane at the chainline.
    this.chainPath = this.computeChainPath(bb, r1, rearAxle, r2);
    const linkCount = Math.round(this.chainPath.length / PITCH);
    this.chainPitch = this.chainPath.length / linkCount;
    const linkGeo = new THREE.BoxGeometry(0.009, 0.0075, PITCH * 1.05);
    const pin = new THREE.CylinderGeometry(0.0022, 0.0022, 0.011, 6);
    pin.rotateZ(Math.PI / 2);
    pin.translate(0, 0, PITCH / 2);
    const link = mergeGeometries([linkGeo.toNonIndexed(), pin.toNonIndexed()]);
    this.chain = new THREE.InstancedMesh(link, this.materials.chain, linkCount);
    this.chain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chain.castShadow = true;
    this.chain.frustumCulled = false;
    this.group.add(this.chain);
    this.linkCount = linkCount;
    this._m = new THREE.Matrix4();
    this._e = new THREE.Euler();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this.ringRadius = r1;
    this.updateChain();
  }

  computeChainPath(c1, R1, c2, R2) {
    // Work in (z, y).
    const dz = c2.z - c1.z, dy = c2.y - c1.y;
    const d = Math.hypot(dz, dy);
    const theta = Math.atan2(dy, dz);
    const alpha = Math.acos((R1 - R2) / d);
    const pts = [];
    const pushArc = (c, r, a0, a1) => {
      const n = Math.max(4, Math.ceil((Math.abs(a1 - a0) * r) / 0.004));
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        pts.push([c.z + Math.cos(a) * r, c.y + Math.sin(a) * r]);
      }
    };
    const top = theta - alpha, bottom = theta + alpha;
    pts.push([c1.z + Math.cos(top) * R1, c1.y + Math.sin(top) * R1]);
    pushArc(c2, R2, top, bottom); // around the cog (rear side)
    pushArc(c1, R1, bottom, top + Math.PI * 2); // around the chainring (front side)
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, length: cum[cum.length - 1] };
  }

  samplePath(u, out) {
    const { pts, cum, length } = this.chainPath;
    u = ((u % length) + length) % length;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= u) lo = mid; else hi = mid;
    }
    const f = (u - cum[lo]) / (cum[hi] - cum[lo] || 1);
    out.z = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f;
    out.y = pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f;
    out.tz = pts[hi][0] - pts[lo][0];
    out.ty = pts[hi][1] - pts[lo][1];
    return out;
  }

  updateChain() {
    // Top run moves forward as the crank turns: links travel toward decreasing path length.
    const offset = -this.crankAngle * this.ringRadius;
    const s = {};
    for (let i = 0; i < this.linkCount; i++) {
      this.samplePath(offset + i * this.chainPitch, s);
      this._p.set(CHAINLINE, s.y, s.z);
      this._e.set(Math.atan2(-s.ty, s.tz), 0, 0);
      this._q.setFromEuler(this._e);
      this._m.compose(this._p, this._q, this._s);
      this.chain.setMatrixAt(i, this._m);
    }
    this.chain.instanceMatrix.needsUpdate = true;
  }

  // Pedal axle positions in bike space: [right, left].
  pedalPositions(outRight, outLeft) {
    const c = Math.cos(this.crankAngle), s = Math.sin(this.crankAngle);
    const { bb } = this.p;
    // Right arm points down at angle 0, left arm up.
    outRight.set(-0.15, bb.y - CRANK_LEN * c, bb.z - CRANK_LEN * s);
    outLeft.set(0.15, bb.y + CRANK_LEN * c, bb.z + CRANK_LEN * s);
  }

  update(dt, speed, pedaling, steerAngle, night) {
    const dAngle = (speed / WHEEL_RADIUS) * dt;
    this.wheelAngle += dAngle;
    this.rearWheel.rotation.x = this.wheelAngle;
    this.frontWheel.rotation.x = this.wheelAngle;
    this.cassette.rotation.x = this.wheelAngle;
    if (pedaling) {
      this.crankAngle += dAngle * (COG_TEETH / RING_TEETH);
    }
    this.crank.rotation.x = this.crankAngle;
    for (const p of this.pedals) p.pivot.rotation.x = -this.crankAngle + Math.sin(this.crankAngle) * 0.25;
    this.updateChain();
    this.steerAngle = steerAngle;
    this.steer.rotation.y = steerAngle;
    const lamp = THREE.MathUtils.clamp(night * 1.4 - 0.2, 0, 1);
    this.headlight.intensity = lamp * 60;
    this.lampLens.material.emissiveIntensity = lamp * 6;
  }

  get cadence() {
    return this.crankAngle;
  }
}
