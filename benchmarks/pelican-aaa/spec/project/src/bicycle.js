import * as THREE from 'three';
import { mergeStaticMeshes } from './merge.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Procedural road bicycle (D3 API, D9 drivetrain).
// Bike-local frame: metres, +Z forward, +Y up, X lateral (right side of the rider = -X).
// Ground contact at y = 0. Drivetrain on the right side (-X).

export const WHEEL_RADIUS = 0.34;   // tyre outer radius (D9)
export const SPOKES_PER_WHEEL = 32; // tangent-laced, 16 per flange
export const CRANK_RATIO = 2.6;     // wheel ω / crank ω (D9)
export const MAX_STEER = 0.5;       // rad, handlebar yaw at |steer| = 1

const CRANK_LEN = 0.17;
const CHAINRING_R = 0.1;
const CHAINRING_TEETH = 50;
const COG_R = 0.036;
const COG_TEETH = 18;
const CHAIN_X = -0.045;
const CHAIN_LINKS = 100;
const PEDAL_X = 0.115;

// Key frame points (z, y) in the side plane.
const P = {
  rearAxle: new THREE.Vector3(0, WHEEL_RADIUS, -0.5),
  frontAxle: new THREE.Vector3(0, WHEEL_RADIUS, 0.5),
  bb: new THREE.Vector3(0, 0.27, -0.09),
};
const SEAT_ANGLE = THREE.MathUtils.degToRad(73);
const HEAD_ANGLE = THREE.MathUtils.degToRad(72);
const seatDir = new THREE.Vector3(0, Math.sin(SEAT_ANGLE), -Math.cos(SEAT_ANGLE));
const headUp = new THREE.Vector3(0, Math.sin(HEAD_ANGLE), -Math.cos(HEAD_ANGLE)); // steering axis, upward
const headFwd = new THREE.Vector3(0, Math.cos(HEAD_ANGLE), Math.sin(HEAD_ANGLE)); // normal to axis, forward
const FORK_OFFSET = 0.045;
// Point on the steering axis closest to the front axle.
P.steerPivot = P.frontAxle.clone().addScaledVector(headFwd, -FORK_OFFSET);
P.headBottom = P.steerPivot.clone().addScaledVector(headUp, (0.66 - P.steerPivot.y) / headUp.y);
P.headTop = P.headBottom.clone().addScaledVector(headUp, 0.14);
P.seatTop = P.bb.clone().addScaledVector(seatDir, 0.52);
P.seatPostTop = P.bb.clone().addScaledVector(seatDir, 0.67);

function v(x, y, z) { return new THREE.Vector3(x, y, z); }

function makeMaterials() {
  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: 0xb0182a, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
    }),
    metal: new THREE.MeshStandardMaterial({ color: 0xd4d8de, metalness: 1, roughness: 0.3 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 1, roughness: 0.4 }),
    chain: new THREE.MeshStandardMaterial({ color: 0x8a8d92, metalness: 1, roughness: 0.38 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x161616, metalness: 0, roughness: 0.92 }),
    tape: new THREE.MeshStandardMaterial({ color: 0x1d1d20, metalness: 0, roughness: 0.75 }),
    leather: new THREE.MeshPhysicalMaterial({ color: 0x3a2416, metalness: 0, roughness: 0.55, sheen: 0.4 }),
    spoke: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.25 }),
  };
}

function tube(curve, radius, mat, segments = 8, radial = 16) {
  return new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, radial, false), mat);
}
function straight(a, b, radius, mat) { return tube(new THREE.LineCurve3(a, b), radius, mat, 2); }
function cap(mesh, pos) { mesh.position.copy(pos); return mesh; }

// Cylinder from a to b (unit cylinder along Y, scaled).
const _up = new THREE.Vector3(0, 1, 0);
function cylinderMatrix(a, b, out = new THREE.Matrix4()) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(_up, d.multiplyScalar(1 / len));
  return out.compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
}

// Gear outline in the XY plane, extruded along Z, then turned so the gear plane is YZ (axle along X).
function gearGeometry(teeth, rOuter, depth, thickness, holeR = 0) {
  const shape = new THREE.Shape();
  const rRoot = rOuter - depth;
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts = [[a, rRoot], [a + step * 0.3, rOuter], [a + step * 0.55, rOuter], [a + step * 0.85, rRoot]];
    pts.forEach(([ang, r], k) => {
      const x = Math.cos(ang) * r, y = Math.sin(ang) * r;
      if (i === 0 && k === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    });
  }
  shape.closePath();
  if (holeR > 0) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 24 });
  g.translate(0, 0, -thickness / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

function buildWheel(mat) {
  const wheel = new THREE.Group();
  const RIM_R = 0.305;
  // Tyre and rim: torus axis along X.
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.0145, 0.0145, 14, 96), mat.rubber);
  tyre.rotation.y = Math.PI / 2;
  const rimGeo = new THREE.TorusGeometry(RIM_R, 0.011, 10, 96);
  rimGeo.scale(1, 1, 1.25);
  const rim = new THREE.Mesh(rimGeo, mat.darkMetal);
  rim.rotation.y = Math.PI / 2;
  const rimBrake = new THREE.Mesh(new THREE.TorusGeometry(RIM_R + 0.006, 0.0085, 8, 96), mat.metal);
  rimBrake.rotation.y = Math.PI / 2;
  wheel.add(tyre, rim, rimBrake);

  // Hub: body + 2 flanges.
  const hubBody = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 20), mat.metal);
  hubBody.rotation.z = Math.PI / 2;
  wheel.add(hubBody);
  for (const s of [-1, 1]) {
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.004, 24), mat.metal);
    flange.rotation.z = Math.PI / 2;
    flange.position.x = s * 0.032;
    wheel.add(flange);
  }

  // Spokes: tangent-laced (cross-3). Half on each flange, alternating leading/trailing.
  const spokeGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 1, 5, 1, true);
  const spokes = new THREE.InstancedMesh(spokeGeo, mat.spoke, SPOKES_PER_WHEEL);
  const cross = (3 * 2 * Math.PI) / (SPOKES_PER_WHEEL / 2);
  const m = new THREE.Matrix4();
  for (let i = 0; i < SPOKES_PER_WHEEL; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const k = Math.floor(i / 2);
    const hubA = (k / (SPOKES_PER_WHEEL / 2)) * Math.PI * 2 + (side > 0 ? 0 : Math.PI / (SPOKES_PER_WHEEL / 2));
    const dir = k % 2 === 0 ? 1 : -1;
    const rimA = hubA + dir * cross * 0.5;
    const a = v(side * 0.032, Math.cos(hubA) * 0.025, Math.sin(hubA) * 0.025);
    const b = v(side * 0.006, Math.cos(rimA) * (RIM_R - 0.008), Math.sin(rimA) * (RIM_R - 0.008));
    spokes.setMatrixAt(i, cylinderMatrix(a, b, m));
    // Nipple.
  }
  spokes.instanceMatrix.needsUpdate = true;
  spokes.computeBoundingSphere();
  wheel.add(spokes);

  // Valve stem.
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8), mat.metal);
  valve.position.set(0, RIM_R - 0.02, 0);
  wheel.add(valve);
  return wheel;
}

// Closed chain path around chainring (c1, r1) and cog (c2, r2) in the (z, y) plane.
function chainPath(c1, r1, c2, r2) {
  const dz = c2.z - c1.z, dy = c2.y - c1.y;
  const D = Math.hypot(dz, dy);
  const phi = Math.atan2(dy, dz);
  const alpha = Math.acos((r1 - r2) / D);
  const segs = [];
  const arc = (c, r, a0, a1) => segs.push({ type: 'arc', c, r, a0, a1, len: Math.abs(a1 - a0) * r });
  const line = (p0, p1) => segs.push({ type: 'line', p0, p1, len: Math.hypot(p1.z - p0.z, p1.y - p0.y) });
  const pt = (c, r, a) => ({ z: c.z + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  arc(c1, r1, phi + alpha, phi + 2 * Math.PI - alpha);
  line(pt(c1, r1, phi - alpha), pt(c2, r2, phi - alpha));
  arc(c2, r2, phi - alpha, phi + alpha);
  line(pt(c2, r2, phi + alpha), pt(c1, r1, phi + alpha));
  const length = segs.reduce((s, g) => s + g.len, 0);
  // Returns {z, y, tz, ty} at arc length s (wraps).
  function at(s, out) {
    s = ((s % length) + length) % length;
    for (const g of segs) {
      if (s <= g.len) {
        const t = s / g.len;
        if (g.type === 'arc') {
          const a = g.a0 + (g.a1 - g.a0) * t;
          out.z = g.c.z + Math.cos(a) * g.r; out.y = g.c.y + Math.sin(a) * g.r;
          out.tz = -Math.sin(a); out.ty = Math.cos(a);
        } else {
          out.z = g.p0.z + (g.p1.z - g.p0.z) * t; out.y = g.p0.y + (g.p1.y - g.p0.y) * t;
          out.tz = (g.p1.z - g.p0.z) / g.len; out.ty = (g.p1.y - g.p0.y) / g.len;
        }
        return out;
      }
      s -= g.len;
    }
    return out;
  }
  return { length, at };
}

function chainLinkGeometry(pitch) {
  const parts = [];
  for (const s of [-1, 1]) {
    const plate = new THREE.BoxGeometry(0.0012, 0.0075, pitch * 1.05);
    plate.translate(s * 0.0042, 0, 0);
    parts.push(plate);
  }
  const roller = new THREE.CylinderGeometry(0.0032, 0.0032, 0.0075, 8);
  roller.rotateZ(Math.PI / 2);
  roller.translate(0, 0, pitch / 2);
  parts.push(roller);
  return mergeGeometries(parts);
}

function buildSaddle(mat) {
  const g = new THREE.SphereGeometry(1, 40, 20);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nose = THREE.MathUtils.smoothstep(z, -0.35, 0.9);
    const w = THREE.MathUtils.lerp(0.074, 0.018, nose);
    const top = y > 0 ? 0.022 : 0.012;
    const dip = -0.006 * Math.exp(-((z + 0.1) ** 2) * 6) * (1 - Math.abs(x)); // shallow channel
    pos.setXYZ(i, x * w, y * top + dip + 0.008 * nose * nose, z * 0.135);
  }
  g.computeVertexNormals();
  const saddle = new THREE.Group();
  saddle.add(new THREE.Mesh(g, mat.leather));
  for (const s of [-1, 1]) {
    const rail = tube(new THREE.CatmullRomCurve3([
      v(s * 0.035, -0.008, -0.11), v(s * 0.03, -0.03, -0.06), v(s * 0.022, -0.03, 0.06), v(s * 0.01, -0.006, 0.12),
    ]), 0.0035, mat.metal, 16, 8);
    saddle.add(rail);
  }
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.04), mat.darkMetal);
  clamp.position.y = -0.035;
  saddle.add(clamp);
  return saddle;
}

export function createBicycle() {
  const mat = makeMaterials();
  const group = new THREE.Group();
  group.name = 'bicycle';

  // ---- Frame (fixed) ----
  const frame = new THREE.Group();
  group.add(frame);
  const headMid = P.headTop.clone().lerp(P.headBottom, 0.5);
  const topFront = P.headTop.clone().addScaledVector(headUp, -0.02);
  const downFront = P.headBottom.clone().addScaledVector(headUp, 0.025);
  frame.add(
    tube(new THREE.LineCurve3(P.headBottom.clone().addScaledVector(headUp, -0.01), P.headTop.clone().addScaledVector(headUp, 0.01)), 0.021, mat.paint, 2),
    straight(P.seatTop.clone().addScaledVector(seatDir, -0.02), topFront, 0.0155, mat.paint),
    tube(new THREE.QuadraticBezierCurve3(P.bb, P.bb.clone().lerp(downFront, 0.5).add(v(0, -0.01, 0)), downFront), 0.021, mat.paint, 12),
    straight(P.bb, P.seatTop.clone().addScaledVector(seatDir, 0.03), 0.016, mat.paint),
    cap(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.075, 24).rotateZ(Math.PI / 2), mat.paint), P.bb),
  );
  void headMid;
  for (const s of [-1, 1]) {
    const drop = P.rearAxle.clone().setX(s * 0.065);
    const bbSide = P.bb.clone().add(v(s * 0.028, 0, -0.01));
    frame.add(tube(new THREE.CatmullRomCurve3([bbSide, bbSide.clone().lerp(drop, 0.45).setX(s * 0.06).add(v(0, -0.01, 0)), drop]), 0.0095, mat.paint, 12, 12));
    const stayTop = P.seatTop.clone().addScaledVector(seatDir, -0.035).setX(s * 0.012);
    frame.add(tube(new THREE.CatmullRomCurve3([stayTop, stayTop.clone().lerp(drop, 0.5).setX(s * 0.055), drop]), 0.0075, mat.paint, 12, 12));
    // Dropout plate.
    frame.add(cap(new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.035, 0.035), mat.darkMetal), drop));
  }
  // Seat-tube collar, seat post, saddle.
  frame.add(cap(new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.02, 20), mat.darkMetal), P.seatTop).rotateX(SEAT_ANGLE - Math.PI / 2));
  frame.add(straight(P.seatTop, P.seatPostTop, 0.0135, mat.metal));
  const saddle = buildSaddle(mat);
  saddle.position.copy(P.seatPostTop).add(v(0, 0.035, 0.015));
  frame.add(saddle);
  const seat = new THREE.Object3D();
  seat.name = 'seat';
  seat.position.copy(saddle.position).add(v(0, 0.022, -0.03));
  group.add(seat);
  // Bottle cage + bottle on the down tube.
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.19, 20), new THREE.MeshPhysicalMaterial({ color: 0xe8eef2, roughness: 0.3, transmission: 0, clearcoat: 0.6 }));
  const dtDir = downFront.clone().sub(P.bb).normalize();
  bottle.position.copy(P.bb).addScaledVector(dtDir, 0.32).add(v(0, 0.045, -0.03));
  bottle.quaternion.setFromUnitVectors(_up, dtDir);
  frame.add(bottle);

  // ---- Rear wheel + cassette ----
  const rearWheel = buildWheel(mat);
  rearWheel.position.copy(P.rearAxle);
  group.add(rearWheel);
  const cassette = new THREE.Group();
  const cogSizes = [11, 13, 15, 18, 21, 25, 28];
  cogSizes.forEach((t, i) => {
    const r = COG_R * (t / COG_TEETH);
    const cog = new THREE.Mesh(gearGeometry(t, r, 0.003, 0.0018, 0.012), mat.metal);
    cog.position.x = CHAIN_X + (3 - i) * 0.0042;
    cassette.add(cog);
  });
  rearWheel.add(cassette);

  // ---- Crankset ----
  const crank = new THREE.Group();
  crank.position.copy(P.bb);
  group.add(crank);
  const ring = new THREE.Mesh(gearGeometry(CHAINRING_TEETH, CHAINRING_R + 0.003, 0.005, 0.003, CHAINRING_R - 0.02), mat.darkMetal);
  ring.position.x = CHAIN_X;
  crank.add(ring);
  for (let i = 0; i < 5; i++) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, CHAINRING_R - 0.01), mat.darkMetal);
    arm.position.x = CHAIN_X - 0.003;
    const a = (i / 5) * Math.PI * 2;
    arm.rotation.x = a;
    arm.position.y = Math.sin(a) * -(CHAINRING_R - 0.01) / 2;
    arm.position.z = Math.cos(a) * (CHAINRING_R - 0.01) / 2;
    crank.add(arm);
  }
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 16).rotateZ(Math.PI / 2), mat.metal);
  crank.add(spindle);
  const pedals = {};
  for (const [side, sx, sy] of [['R', -1, -1], ['L', 1, 1]]) {
    const armGeo = new THREE.BoxGeometry(0.012, CRANK_LEN + 0.03, 0.026);
    const pa = armGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const t = (pa.getY(i) + (CRANK_LEN + 0.03) / 2) / (CRANK_LEN + 0.03);
      pa.setZ(i, pa.getZ(i) * (sy > 0 ? 1 - 0.4 * t : 0.6 + 0.4 * t));
    }
    armGeo.computeVertexNormals();
    const arm = new THREE.Mesh(armGeo, mat.metal);
    arm.position.set(sx * 0.078, sy * CRANK_LEN / 2, 0);
    crank.add(arm);
    const pedal = new THREE.Group();
    pedal.position.set(sx * 0.084, sy * CRANK_LEN, 0);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.07, 10).rotateZ(Math.PI / 2), mat.metal);
    axle.position.x = sx * 0.03;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.085), mat.darkMetal);
    body.position.x = sx * (PEDAL_X - 0.084 + 0.01);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.006, 0.07), mat.rubber);
    tread.position.copy(body.position).setY(0.009);
    pedal.add(axle, body, tread);
    const marker = new THREE.Object3D();
    marker.position.set(sx * (PEDAL_X - 0.084), 0, 0);
    pedal.add(marker);
    crank.add(pedal);
    pedals[side] = { pedal, marker };
  }

  // ---- Chain ----
  const path = chainPath({ z: P.bb.z, y: P.bb.y }, CHAINRING_R, { z: P.rearAxle.z, y: P.rearAxle.y }, COG_R);
  const pitch = path.length / CHAIN_LINKS;
  const chain = new THREE.InstancedMesh(chainLinkGeometry(pitch), mat.chain, CHAIN_LINKS);
  chain.frustumCulled = false;
  group.add(chain);
  const _s = {}, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
  const _fwd = new THREE.Vector3(0, 0, 1), _t = new THREE.Vector3();
  function placeChain(offset) {
    for (let i = 0; i < CHAIN_LINKS; i++) {
      path.at(offset + i * pitch, _s);
      _p.set(CHAIN_X, _s.y, _s.z);
      _t.set(0, _s.ty, _s.tz);
      _q.setFromUnitVectors(_fwd, _t);
      // Odd links: outer plates (slightly wider) by scale.
      _one.set(i % 2 ? 1.25 : 1, 1, 1);
      chain.setMatrixAt(i, _m.compose(_p, _q, _one));
    }
    chain.instanceMatrix.needsUpdate = true;
  }

  // ---- Steering assembly: fork, head parts, front wheel, stem, handlebar ----
  // World = T(pivot) · Rx(tilt) · Ry(yaw) · Rx(-tilt) · T(-pivot): yaw about the head-tube axis.
  const tilt = -(Math.PI / 2 - HEAD_ANGLE);
  const steerOuter = new THREE.Group();
  steerOuter.position.copy(P.steerPivot);
  steerOuter.rotation.x = tilt;
  const steerYaw = new THREE.Group();
  steerOuter.add(steerYaw);
  const steer = new THREE.Group();
  steer.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tilt);
  steer.position.copy(P.steerPivot).negate().applyQuaternion(steer.quaternion);
  steerYaw.add(steer);
  group.add(steerOuter);

  const crown = P.headBottom.clone().addScaledVector(headUp, -0.015);
  for (const s of [-1, 1]) {
    const top = crown.clone().setX(s * 0.045);
    const end = P.frontAxle.clone().setX(s * 0.052);
    const mid = P.steerPivot.clone().addScaledVector(headUp, 0.09).setX(s * 0.05);
    steer.add(tube(new THREE.CatmullRomCurve3([top, top.clone().lerp(mid, 0.5), mid, end]), 0.011, mat.paint, 20, 12));
  }
  steer.add(cap(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.05), mat.paint), crown).rotateX(tilt));
  // Headset spacers + stem.
  const steererTop = P.headTop.clone().addScaledVector(headUp, 0.045);
  steer.add(straight(P.headTop, steererTop, 0.017, mat.darkMetal));
  const stemEnd = steererTop.clone().add(v(0, 0.02, 0.1));
  steer.add(straight(steererTop.clone().addScaledVector(headUp, -0.015), stemEnd, 0.0145, mat.darkMetal));
  steer.add(cap(new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.045, 16).rotateZ(Math.PI / 2), mat.darkMetal), stemEnd));
  // Drop handlebar (one curve, both sides).
  const c = stemEnd;
  const barPts = (s) => [
    c.clone().add(v(s * 0.0, 0, 0)), c.clone().add(v(s * 0.14, 0, 0)), c.clone().add(v(s * 0.2, 0.0, 0.03)),
    c.clone().add(v(s * 0.21, -0.005, 0.085)), c.clone().add(v(s * 0.212, -0.06, 0.1)),
    c.clone().add(v(s * 0.212, -0.12, 0.06)), c.clone().add(v(s * 0.21, -0.13, -0.03)),
  ];
  const gripL = new THREE.Object3D(); gripL.name = 'gripL';
  const gripR = new THREE.Object3D(); gripR.name = 'gripR';
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3(barPts(s), false, 'centripetal');
    steer.add(tube(curve, 0.0125, mat.tape, 48, 12));
    // Brake hood + lever.
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.035, 0.05), mat.rubber);
    hood.position.copy(c).add(v(s * 0.21, 0.015, 0.085));
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.09, 0.012), mat.metal);
    lever.position.copy(c).add(v(s * 0.21, -0.035, 0.112));
    lever.rotation.x = 0.25;
    steer.add(hood, lever);
    // Grip marker on the bar tops, near the hoods.
    (s > 0 ? gripL : gripR).position.copy(c).add(v(s * 0.2, 0.0, 0.04));
  }
  steer.add(gripL, gripR);
  // Front brake caliper.
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.02), mat.metal);
  caliper.position.copy(crown).add(v(0, -0.02, 0.03));
  steer.add(caliper);
  const frontWheel = buildWheel(mat);
  frontWheel.position.copy(P.frontAxle);
  steer.add(frontWheel);
  // Rear brake caliper on the seat-stay bridge.
  const rearCaliper = caliper.clone();
  rearCaliper.position.copy(P.rearAxle).add(v(0, 0.31, 0.05));
  frame.add(rearCaliper);

  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // ---- State ----
  let wheelAngle = 0;
  let crankAngle = 0;
  placeChain(0);

  function update(dt, { speed = 0, steer: steerIn = 0 } = {}) {
    wheelAngle += (speed / WHEEL_RADIUS) * dt;
    if (wheelAngle > 1e4) wheelAngle -= Math.PI * 2 * CRANK_RATIO * 1000; // keep precision, same phase
    crankAngle = wheelAngle / CRANK_RATIO;
    rearWheel.rotation.x = wheelAngle;
    frontWheel.rotation.x = wheelAngle;
    crank.rotation.x = crankAngle;
    pedals.L.pedal.rotation.x = -crankAngle;
    pedals.R.pedal.rotation.x = -crankAngle;
    // Ring turns top-forward → path parameter decreases (path runs counter-clockwise in (z,y)).
    placeChain(-crankAngle * CHAINRING_R);
    // steer > 0 = turn right (-X side) → negative yaw about +Y.
    steerYaw.rotation.y = -THREE.MathUtils.clamp(steerIn, -1, 1) * MAX_STEER;
  }

  function getPedalWorld(side, target = new THREE.Vector3()) {
    return pedals[side === 'L' ? 'L' : 'R'].marker.getWorldPosition(target);
  }

  // Perf (T07): bake static leaf meshes per parent + material; animated nodes are kept.
  const merged = mergeStaticMeshes(group, new Set([rearWheel, frontWheel, crank, steerYaw, pedals.L.pedal, pedals.R.pedal]));
  group.userData.merged = merged;

  return {
    group, update, getPedalWorld, seat, gripL, gripR,
    get crankAngle() { return crankAngle; },
    wheelRadius: WHEEL_RADIUS,
    pedalCentre: P.bb.clone(),
    crankLength: CRANK_LEN,
  };
}
