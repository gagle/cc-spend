// World assembly: terrain and road, lake, trees (LOD), grass, dust and falling leaves, wind.
import * as THREE from 'three';
import { Terrain } from './terrain.js';
import { Water } from './water.js';
import { Trees } from './trees.js';
import { Grass } from './grass.js';
import { Dust, Leaves } from './particles.js';

export class World {
  constructor(scene, sky) {
    this.scene = scene;
    this.terrain = new Terrain();
    scene.add(this.terrain.createMesh());
    scene.add(this.terrain.createRoadMesh());
    this.water = new Water(scene, this.terrain, sky);
    this.trees = new Trees(scene, this.terrain);
    this.grass = new Grass(scene, this.terrain, sky);
    this.dust = new Dust(scene, sky);
    this.leaves = new Leaves(scene, this.terrain);
    this.wind = 0.6;
    this.time = 0;
    this._contact = new THREE.Vector3();
    this._back = new THREE.Vector3();
    this._center = new THREE.Vector3();
  }

  applyQuality(preset) {
    this.grass.build(preset.grassCount, preset.grassTile);
    this.water.setQuality(preset.reflectionScale);
    this.trees.setDistances(preset.treeNear, preset.treeMid);
    this.leaves.setCount(preset.leaves);
    this.water.hideDuringReflection = [this.grass.mesh, this.dust.points, this.leaves.mesh];
  }

  update(dt, { player, bikeGroup, camera, cameraMode, orbitTarget, viewportHeight }) {
    this.time += dt;
    const t = this.time;
    this.wind = 0.55 + 0.3 * Math.sin(t * 0.21) + 0.18 * Math.sin(t * 0.57 + 1.3) + 0.1 * Math.sin(t * 1.7);

    // Grass tile centre: ahead of the bike in chase view, the orbit target otherwise.
    if (cameraMode === 'chase') {
      this._center.copy(player.position).addScaledVector(player.forward, this.grass.uniforms.uTile.value * 0.22);
    } else {
      this._center.copy(orbitTarget);
    }
    this.grass.update(this._center, player.position, this.wind);
    this.trees.update(camera);

    // Dust from the rear wheel contact patch; heavier off-road.
    bikeGroup.updateMatrixWorld();
    this._contact.set(0, 0.02, -0.55).applyMatrix4(bikeGroup.matrixWorld);
    this._back.copy(player.forward).multiplyScalar(-player.speed * 0.25);
    const rate = player.speed > 1.2 ? player.speed * (player.offRoad ? 9 : 0.6) : 0;
    this.dust.update(dt, this._contact, this._back, rate, camera, viewportHeight);

    this.leaves.update(dt, t, player.position, this.wind);
  }
}
