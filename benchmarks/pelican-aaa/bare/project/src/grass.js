// Wind-animated instanced grass field (custom shader) on a wrapping tile that follows the player.
import * as THREE from 'three';
import { shader } from './shaders.js';
import { mulberry32 } from './noise.js';

function createBladeGeometry() {
  const segments = 4;
  const positions = [];
  const indices = [];
  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    const w = 1 - Math.pow(t, 1.4) * 0.85;
    positions.push(-0.5 * w, t, 0, 0.5 * w, t, 0);
  }
  positions.push(0, 1, 0);
  for (let i = 0; i < segments - 1; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const last = (segments - 1) * 2;
  indices.push(last, last + 1, segments * 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

export class Grass {
  constructor(scene, terrain, sky) {
    this.scene = scene;
    this.terrain = terrain;
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(this.uniforms, terrain.textureUniforms, {
      uCenter: { value: new THREE.Vector3() },
      uTile: { value: 64 },
      uTime: sky.shared.uTime,
      uWindDir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
      uWindStrength: { value: 0.6 },
      uBikePos: { value: new THREE.Vector3() },
      uLightDir: sky.shared.uLightDir,
      uLightColor: sky.shared.uLightColor,
      uAmbient: sky.shared.uAmbient,
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader: shader('grass.vert.glsl'),
      fragmentShader: shader('grass.frag.glsl'),
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.mesh = null;
    this.count = 0;
  }

  build(count, tile) {
    if (this.mesh && this.count === count && this.uniforms.uTile.value === tile) return;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.count = count;
    this.uniforms.uTile.value = tile;
    const geo = createBladeGeometry();
    const rng = mulberry32(1234);
    const offsets = new Float32Array(count * 4);
    const shapes = new Float32Array(count * 2);
    // Jittered grid for even coverage.
    const side = Math.ceil(Math.sqrt(count));
    const cell = tile / side;
    for (let i = 0; i < count; i++) {
      const gx = i % side, gz = Math.floor(i / side);
      offsets[i * 4] = (gx + rng()) * cell;
      offsets[i * 4 + 1] = (gz + rng()) * cell;
      offsets[i * 4 + 2] = rng() * Math.PI * 2;
      offsets[i * 4 + 3] = rng();
      const tall = rng() < 0.08 ? 1.6 : 1;
      shapes[i * 2] = (0.32 + rng() * 0.45) * tall;
      shapes[i * 2 + 1] = 0.035 + rng() * 0.035;
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 4));
    geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shapes, 2));
    geo.instanceCount = count;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'grass';
    this.scene.add(this.mesh);
  }

  update(center, bikePos, wind) {
    this.uniforms.uCenter.value.copy(center);
    this.uniforms.uBikePos.value.copy(bikePos);
    this.uniforms.uWindStrength.value = wind;
  }

  set visible(v) {
    if (this.mesh) this.mesh.visible = v;
  }
}
