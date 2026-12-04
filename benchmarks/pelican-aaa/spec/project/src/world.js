import * as THREE from 'three';
import { createRoad, createTerrain, createRoadMesh, heightAt } from './terrain.js';
import { createSky } from './sky.js';
import { createWater } from './water.js';
import { createGrass } from './grass.js';
import { createTrees } from './trees.js';

const SHADOW_HALF = 40;   // m, shadow camera box half size around the bike (D7)
const LIGHT_DIST = 120;   // m, light distance from the shadow centre

/** Composes terrain, road and sky; later tasks add water, grass, trees, particles. */
export function createWorld(scene, renderer, quality) {
  const road = createRoad();

  const terrain = createTerrain(road);
  scene.add(terrain);

  const roadMesh = createRoadMesh(road);
  roadMesh.material.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  scene.add(roadMesh);

  const sky = createSky(scene);
  const sun = sky.sunLight;
  const cam = sun.shadow.camera;
  Object.assign(cam, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: LIGHT_DIST * 2 });
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;

  const water = createWater(renderer, scene, quality);
  water.uniforms.uSunDir.value = sky.sunDir;
  water.uniforms.uSunColor.value = sky.uniforms.uSunColor.value;

  let grass = null, trees = null;
  function buildGrass(n) {
    if (grass) { scene.remove(grass.mesh); water.hidden.splice(water.hidden.indexOf(grass.mesh), 1); grass.dispose(); }
    grass = createGrass(n, road);
    const u = grass.uniforms;
    u.uSunDir.value = sky.sunDir;
    u.uSunColor.value = sun.color;
    u.uSkyColor.value = sky.hemiLight.color;
    u.uGroundColor.value = sky.hemiLight.groundColor;
    scene.add(grass.mesh);
    grass.mesh.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; }); // static (T07 perf)
    water.hidden.push(grass.mesh);
    console.log(`grass instances ${grass.count}`);
  }
  function buildTrees(n) {
    if (trees) { scene.remove(trees); trees.dispose(); }
    trees = createTrees(n, road);
    scene.add(trees);
    console.log(`trees ${trees.userData.count}, leaf clumps ${trees.leafClumps.length}`);
  }

  function setQuality(q) {
    sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    if (!grass || grass.count !== q.grassCount) buildGrass(q.grassCount);
    if (!trees || trees.userData.requested !== q.treeCount) buildTrees(q.treeCount);
    water.setQuality(q);
  }
  setQuality(quality);

  const wind = new THREE.Vector2(1, 0);

  const center = new THREE.Vector3();
  const updaters = []; // later systems: (dt, ctx) => void

  function update(dt, { hours = 12, bikePos, camera, time = 0 } = {}) {
    sky.update(hours);
    sky.uniforms.uTime.value = time;
    if (camera) sky.mesh.position.copy(camera.position);
    renderer.toneMappingExposure = sky.exposure;

    // Shadow box follows the bike; snap to texels to stop shimmering.
    if (bikePos) center.copy(bikePos);
    else if (camera) center.set(camera.position.x, 0, camera.position.z);
    const texel = (SHADOW_HALF * 2) / sun.shadow.mapSize.x;
    center.x = Math.round(center.x / texel) * texel;
    center.z = Math.round(center.z / texel) * texel;
    center.y = heightAt(center.x, center.z);
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(sky.sunDir, LIGHT_DIST);
    sky.moonLight.target.position.copy(center);
    sky.moonLight.position.copy(center).addScaledVector(sky.moonDir, LIGHT_DIST);

    // Wind slowly veers; strength breathes over ~20 s.
    const wa = 0.7 + Math.sin(time * 0.03) * 0.6;
    wind.set(Math.cos(wa), Math.sin(wa));
    grass.uniforms.uWindStrength.value = 0.8 + 0.35 * Math.sin(time * 0.31) * Math.sin(time * 0.17);
    grass.uniforms.uSunIntensity.value = sun.intensity;
    grass.uniforms.uHemiIntensity.value = sky.hemiLight.intensity;
    grass.update(time, wind);
    trees.update(camera);

    for (const fn of updaters) fn(dt, { hours, bikePos, camera, time, wind });

    // Last: the reflection pass sees the final state of every system.
    water.update(time, camera);
  }

  return {
    road, heightAt, sky, terrain, roadMesh, water, wind, update, setQuality, updaters,
    get grass() { return grass; },
    get trees() { return trees; },
  };
}
