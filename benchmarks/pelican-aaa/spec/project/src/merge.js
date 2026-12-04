import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Draw-call reduction: under every node of `root`, merge the direct leaf Mesh children that share
 * material + shadow flags into one Mesh (geometry baked with each child's local matrix).
 * Animated objects must be Groups or listed in `keep` (they and their own transforms stay).
 * Returns { before, after } leaf mesh counts.
 */
export function mergeStaticMeshes(root, keep = new Set()) {
  let before = 0, after = 0;
  const visit = (node) => {
    for (const c of [...node.children]) if (c.children.length) visit(c);
    const buckets = new Map();
    for (const c of node.children) {
      if (!c.isMesh || c.isInstancedMesh || c.isSkinnedMesh || c.children.length || keep.has(c) || !c.visible) continue;
      if (Array.isArray(c.material) || c.geometry.groups.length) continue;
      const k = `${c.material.uuid}|${c.castShadow}|${c.receiveShadow}|${c.renderOrder}`;
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(c);
    }
    for (const list of buckets.values()) {
      before += list.length;
      if (list.length < 2) { after += list.length; continue; }
      const indexed = list.every((m) => m.geometry.index);
      const geos = list.map((m) => {
        m.updateMatrix();
        let g = m.geometry.clone();
        if (!indexed && g.index) g = g.toNonIndexed();
        return g.applyMatrix4(m.matrix);
      });
      // mergeGeometries needs identical attribute sets; keep only the shared ones.
      const names = Object.keys(geos[0].attributes).filter((n) => geos.every((g) => g.attributes[n]));
      for (const g of geos) for (const n of Object.keys(g.attributes)) if (!names.includes(n)) g.deleteAttribute(n);
      for (const g of geos) for (const n of Object.keys(g.morphAttributes)) delete g.morphAttributes[n];
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) { after += list.length; continue; }
      const first = list[0];
      const mesh = new THREE.Mesh(merged, first.material);
      mesh.name = `merged:${first.name || first.material.name || 'mesh'}`;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.renderOrder = first.renderOrder;
      mesh.matrixAutoUpdate = false;
      for (const m of list) node.remove(m);
      node.add(mesh);
      after += 1;
    }
  };
  visit(root);
  return { before, after };
}
