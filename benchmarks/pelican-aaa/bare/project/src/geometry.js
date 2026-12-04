// Shared procedural geometry helpers: oriented cylinders, elliptic tapered tubes (updatable), gears.
import * as THREE from 'three';

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

// Unit cylinder from y=0 to y=1, for placeBetween().
export function unitCylinder(radiusTop, radiusBottom, radial = 12, heightSeg = 1) {
  const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, 1, radial, heightSeg);
  g.translate(0, 0.5, 0);
  return g;
}

export function placeBetween(obj, a, b) {
  _dir.subVectors(b, a);
  const len = _dir.length();
  obj.position.copy(a);
  obj.quaternion.setFromUnitVectors(_up, _dir.multiplyScalar(1 / (len || 1)));
  obj.scale.set(1, len, 1);
}

// Static cylinder geometry baked between two points.
export function cylinderBetween(a, b, r0, r1 = r0, radial = 12) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/**
 * Tube along a curve with an elliptic, tapered cross-section.
 * opts: { rx(t), ry(t), offY(t), tubular, radial, side (Vector3), color(t, phi) }
 * Returns a geometry with geometry.userData.update(curve) to rebuild positions in place.
 */
export function ellipticTube(curve, opts) {
  const tubular = opts.tubular ?? 48;
  const radial = opts.radial ?? 16;
  const rx = opts.rx, ry = opts.ry ?? opts.rx;
  const offY = opts.offY ?? (() => 0);
  const sideRef = opts.side ?? new THREE.Vector3(1, 0, 0);
  const rows = tubular + 1, cols = radial + 1;
  const positions = new Float32Array((rows * cols + 2) * 3);
  const uvs = new Float32Array((rows * cols + 2) * 2);
  const colors = opts.color ? new Float32Array((rows * cols + 2) * 3) : null;
  const indices = [];
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * cols + j, b = (i + 1) * cols + j;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const capStart = rows * cols, capEnd = rows * cols + 1;
  for (let j = 0; j < radial; j++) {
    indices.push(capStart, j + 1, j);
    const last = tubular * cols;
    indices.push(capEnd, last + j, last + j + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);

  const T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), C = new THREE.Vector3();
  const col = new THREE.Color();
  const update = (crv) => {
    for (let i = 0; i < rows; i++) {
      const t = i / tubular;
      crv.getPointAt(t, C);
      crv.getTangentAt(t, T);
      S.copy(sideRef).addScaledVector(T, -T.dot(sideRef)).normalize();
      U.crossVectors(T, S).normalize();
      const ax = rx(t), ay = ry(t), oy = offY(t);
      for (let j = 0; j < cols; j++) {
        const phi = (j / radial) * Math.PI * 2;
        const cx = Math.cos(phi), sy = Math.sin(phi);
        const k = (i * cols + j) * 3;
        positions[k] = C.x + S.x * cx * ax + U.x * (sy * ay + oy);
        positions[k + 1] = C.y + S.y * cx * ax + U.y * (sy * ay + oy);
        positions[k + 2] = C.z + S.z * cx * ax + U.z * (sy * ay + oy);
        uvs[(i * cols + j) * 2] = j / radial;
        uvs[(i * cols + j) * 2 + 1] = t;
        if (colors) {
          opts.color(t, phi, col);
          colors[k] = col.r; colors[k + 1] = col.g; colors[k + 2] = col.b;
        }
      }
      if (i === 0 || i === tubular) {
        const k = (i === 0 ? capStart : capEnd) * 3;
        positions[k] = C.x + U.x * oy;
        positions[k + 1] = C.y + U.y * oy;
        positions[k + 2] = C.z + U.z * oy;
        if (colors) {
          opts.color(t, 0, col);
          colors[k] = col.r; colors[k + 1] = col.g; colors[k + 2] = col.b;
        }
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };
  update(curve);
  geo.userData.update = update;
  return geo;
}

// Flat gear (chainring / cog) lying in the YZ plane, centred on the origin, thickness along X.
export function gearGeometry(teeth, radius, thickness, innerRadius = 0, spokes = 0) {
  const shape = new THREE.Shape();
  const toothH = 0.0045;
  for (let i = 0; i <= teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const phase = i % 4;
    const r = phase === 1 || phase === 2 ? radius + toothH : radius - toothH * 0.3;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  if (innerRadius > 0) {
    if (spokes > 0) {
      // Spider cut-outs between arms.
      for (let s = 0; s < spokes; s++) {
        const a0 = (s / spokes) * Math.PI * 2 + 0.18, a1 = ((s + 1) / spokes) * Math.PI * 2 - 0.18;
        const hole = new THREE.Path();
        const r0 = innerRadius * 0.35, r1 = innerRadius;
        hole.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
        hole.absarc(0, 0, r1, a0, a1, false);
        hole.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0);
        hole.absarc(0, 0, r0, a1, a0, true);
        shape.holes.push(hole);
      }
    } else {
      const hole = new THREE.Path();
      hole.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 24 });
  geo.translate(0, 0, -thickness / 2);
  // Shape XY plane -> bike YZ plane (shape x -> z, shape y -> y, extrusion -> x).
  geo.rotateY(-Math.PI / 2);
  return geo;
}
