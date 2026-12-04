// Lake: custom water shader with a planar reflection rendered from a mirrored camera.
import * as THREE from 'three';
import { shader } from './shaders.js';
import { WATER_LEVEL, LAKE_RADIUS } from './terrain.js';

export class Water {
  constructor(scene, terrain, sky) {
    this.scene = scene;
    const geo = new THREE.CircleGeometry(LAKE_RADIUS + 50, 128);
    geo.rotateX(-Math.PI / 2);
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(this.uniforms, terrain.textureUniforms, {
      uReflection: { value: null },
      uUseReflection: { value: 0 },
      uTextureMatrix: { value: new THREE.Matrix4() },
      uWaterLevel: { value: WATER_LEVEL },
      uTime: sky.shared.uTime,
      uLightDir: sky.shared.uLightDir,
      uLightColor: sky.shared.uLightColor,
      uAmbient: sky.shared.uAmbient,
      uSkyZenith: sky.shared.uSkyZenith,
      uSkyHorizon: sky.shared.uSkyHorizon,
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader: shader('water.vert.glsl'),
      fragmentShader: shader('water.frag.glsl'),
      uniforms: this.uniforms,
      transparent: true,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = WATER_LEVEL;
    this.mesh.name = 'water';
    scene.add(this.mesh);

    this.renderTarget = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType });
    this.virtualCamera = new THREE.PerspectiveCamera();
    this.scale = 0.4;
    this.hideDuringReflection = [];

    this._plane = new THREE.Plane();
    this._normal = new THREE.Vector3(0, 1, 0);
    this._mirrorPos = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._rot = new THREE.Matrix4();
    this._lookAt = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._clip = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._frustum = new THREE.Frustum();
    this._pm = new THREE.Matrix4();
    this._sphere = new THREE.Sphere(new THREE.Vector3(0, WATER_LEVEL, 0), LAKE_RADIUS + 50);
  }

  setQuality(scale) {
    this.scale = scale;
  }

  setSize(width, height) {
    this.renderTarget.setSize(Math.max(64, Math.floor(width * this.scale)), Math.max(64, Math.floor(height * this.scale)));
  }

  // Render the mirrored scene into the reflection texture (skipped when the lake is not visible).
  update(renderer, camera) {
    this._pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._pm);
    const visible = this._frustum.intersectsSphere(this._sphere);
    this.uniforms.uUseReflection.value = 0;
    if (!visible) return;

    const normal = this._normal.set(0, 1, 0);
    this._mirrorPos.set(0, WATER_LEVEL, 0);
    this._camPos.setFromMatrixPosition(camera.matrixWorld);
    const view = this._view.subVectors(this._mirrorPos, this._camPos);
    if (view.dot(normal) > 0) return; // camera below the surface

    view.reflect(normal).negate().add(this._mirrorPos);
    this._rot.extractRotation(camera.matrixWorld);
    this._lookAt.set(0, 0, -1).applyMatrix4(this._rot).add(this._camPos);
    const target = this._target.subVectors(this._mirrorPos, this._lookAt);
    target.reflect(normal).negate().add(this._mirrorPos);

    const vc = this.virtualCamera;
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(normal);
    vc.lookAt(target);
    vc.far = camera.far;
    vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);

    const tm = this.uniforms.uTextureMatrix.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);

    // Oblique near plane clipping at the water surface.
    this._plane.setFromNormalAndCoplanarPoint(normal, this._mirrorPos);
    this._plane.applyMatrix4(vc.matrixWorldInverse);
    const clip = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = vc.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1.0 - 0.003;
    pm.elements[14] = clip.w;

    this.mesh.visible = false;
    const hidden = this.hideDuringReflection.filter((o) => o && o.visible);
    hidden.forEach((o) => (o.visible = false));
    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(this.scene, vc);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    hidden.forEach((o) => (o.visible = true));
    this.mesh.visible = true;

    this.uniforms.uReflection.value = this.renderTarget.texture;
    this.uniforms.uUseReflection.value = 1;
  }
}
