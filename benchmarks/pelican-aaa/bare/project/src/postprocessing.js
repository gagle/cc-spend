// Post-processing chain: HDR scene target with depth -> SSAO -> depth of field -> bloom -> SMAA -> tone map output.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { shader } from './shaders.js';

export class PostProcessing {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;
    this.flags = { ssao: true, dof: true, bloom: true, smaa: true };
    this.focusDistance = 5;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = size.x, h = size.y;
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
      depthBuffer: true,
    });
    const opts = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(w, h, opts);
    this.rtB = new THREE.WebGLRenderTarget(w, h, opts);
    this.aoRT = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { depthBuffer: false });

    const vert = shader('fullscreen.vert.glsl');
    this.ssaoMat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: shader('ssao.frag.glsl'),
      uniforms: {
        tDepth: { value: this.sceneRT.depthTexture },
        uProjection: { value: new THREE.Matrix4() },
        uInvProjection: { value: new THREE.Matrix4() },
        uRadius: { value: 0.9 },
        uIntensity: { value: 1.4 },
        uBias: { value: 0.012 },
        uAspect: { value: w / h },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.aoCompositeMat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: shader('ao_composite.frag.glsl'),
      uniforms: {
        tColor: { value: null },
        tAO: { value: this.aoRT.texture },
        tDepth: { value: this.sceneRT.depthTexture },
        uAOTexel: { value: new THREE.Vector2(2 / w, 2 / h) },
        uStrength: { value: 0.85 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.dofMat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: shader('dof.frag.glsl'),
      uniforms: {
        tColor: { value: null },
        tDepth: { value: this.sceneRT.depthTexture },
        uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
        uFocus: { value: 5 },
        uAperture: { value: 0.55 },
        uMaxBlur: { value: 7 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.ssaoMat);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.4, 0.5, 1.6);
    this.smaa = new SMAAPass(w, h);
    this.output = new OutputPass();
  }

  configure(preset) {
    this.enabled = preset.postProcessing;
    this.flags.ssao = preset.ssao;
    this.flags.dof = preset.dof;
    this.flags.bloom = preset.bloom;
    this.flags.smaa = preset.smaa;
  }

  setSize() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = size.x, h = size.y;
    this.sceneRT.setSize(w, h);
    this.rtA.setSize(w, h);
    this.rtB.setSize(w, h);
    this.aoRT.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.ssaoMat.uniforms.uAspect.value = w / h;
    this.aoCompositeMat.uniforms.uAOTexel.value.set(2 / w, 2 / h);
    this.dofMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.bloom.setSize(w, h);
    this.smaa.setSize(w, h);
    this.output.setSize(w, h);
  }

  blit(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(dt) {
    const { renderer, scene, camera } = this;
    if (!this.enabled) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    let read = this.sceneRT;
    const other = () => (read === this.rtA ? this.rtB : this.rtA);

    if (this.flags.ssao) {
      const u = this.ssaoMat.uniforms;
      u.uProjection.value.copy(camera.projectionMatrix);
      u.uInvProjection.value.copy(camera.projectionMatrixInverse);
      this.blit(this.ssaoMat, this.aoRT);
      const cu = this.aoCompositeMat.uniforms;
      cu.tColor.value = read.texture;
      cu.uNear.value = camera.near;
      cu.uFar.value = camera.far;
      const target = other();
      this.blit(this.aoCompositeMat, target);
      read = target;
    }

    if (this.flags.dof) {
      const u = this.dofMat.uniforms;
      u.tColor.value = read.texture;
      u.uFocus.value = this.focusDistance;
      u.uNear.value = camera.near;
      u.uFar.value = camera.far;
      const target = other();
      this.blit(this.dofMat, target);
      read = target;
    }

    // Bloom composites additively in place on the current buffer.
    if (this.flags.bloom) this.bloom.render(renderer, null, read, dt, false);

    if (this.flags.smaa) {
      const target = other();
      this.smaa.renderToScreen = false;
      this.smaa.render(renderer, target, read, dt, false);
      read = target;
    }

    this.output.renderToScreen = true;
    this.output.render(renderer, null, read, dt, false);
  }
}
