import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

// Tone mapping: WebGLRenderer applies toneMapping only when it renders to the screen (render
// target null). RenderPass/GTAO/Bokeh/Bloom draw into the composer's HalfFloat targets in linear
// HDR; OutputPass alone applies renderer.toneMapping + toneMappingExposure + sRGB → no double map.

const BOKEH = { aperture: 0.00012, maxblur: 0.005 }; // subtle: ~full blur > 40 m behind focus
const BLOOM = { strength: 0.32, radius: 0.45, threshold: 0.85 };

/**
 * D10 chain: RenderPass → GTAOPass (medium half res, high full) → BokehPass → UnrealBloomPass → OutputPass → SMAAPass.
 * quality.post === false → plain renderer.render (MSAA from the antialias context).
 * Perf: one G-buffer scene pass (GTAO normals + depth) is shared — Bokeh reads GTAO's DepthTexture
 * instead of its own depth re-render. gbufferHidden() objects (instanced-attribute grass, sky dome)
 * are skipped in the G-buffer: an override material cannot run their custom instancing.
 * Extra opts param is additive to D3.
 */
export function createPost(renderer, scene, camera, quality, { gbufferHidden = () => [] } = {}) {
  let composer = null;
  let passes = null;
  const size = new THREE.Vector2();
  const tmp = new THREE.Vector3();

  function dispose() {
    if (!composer) return;
    for (const p of composer.passes) p.dispose?.();
    composer.renderTarget1.dispose();
    composer.renderTarget2.dispose();
    composer = null;
    passes = null;
  }

  function build(q) {
    dispose();
    if (!q.post) return;
    renderer.getSize(size);
    const pr = renderer.getPixelRatio();
    const w = size.x, h = size.y;
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 0 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);

    const renderPass = new RenderPass(scene, camera);

    const aoScale = q.name === 'high' ? 1 : 0.5;
    const gtao = new GTAOPass(scene, camera, w * pr * aoScale, h * pr * aoScale, undefined,
      { radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1, screenSpaceRadius: false },
      { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 12 });
    gtao.blendIntensity = 0.85;
    const gtaoSetSize = gtao.setSize.bind(gtao);
    gtao.setSize = (sw, sh) => gtaoSetSize(Math.max(1, Math.round(sw * aoScale)), Math.max(1, Math.round(sh * aoScale)));

    const gtaoRender = gtao.render.bind(gtao);
    gtao.render = (r, wb, rb, dt, mask) => {
      const hidden = gbufferHidden().filter((o) => o && o.visible);
      for (const o of hidden) o.visible = false;
      try { gtaoRender(r, wb, rb, dt, mask); } finally { for (const o of hidden) o.visible = true; }
    };

    const bokeh = new BokehPass(scene, camera, { focus: 5, ...BOKEH });
    bokeh.materialBokeh.defines.DEPTH_PACKING = 0; // raw DepthTexture from the GTAO G-buffer
    bokeh.materialBokeh.needsUpdate = true;
    bokeh.renderTargetDepth.dispose();
    bokeh.render = function (r, writeBuffer, readBuffer) {
      this.uniforms.tColor.value = readBuffer.texture;
      this.uniforms.tDepth.value = gtao.depthTexture;
      this.uniforms.nearClip.value = camera.near;
      this.uniforms.farClip.value = camera.far;
      r.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      if (!this.renderToScreen) r.clear();
      this.fsQuad.render(r);
    };
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    const output = new OutputPass();
    const smaa = new SMAAPass(w * pr, h * pr);

    for (const p of [renderPass, gtao, bokeh, bloom, output, smaa]) composer.addPass(p);
    passes = { renderPass, gtao, bokeh, bloom, output, smaa };
  }

  build(quality);

  return {
    get enabled() { return !!composer; },
    get passes() { return passes; },
    /** focusTarget: world Vector3 (bike) → Bokeh focus = camera distance. */
    render(dt, focusTarget) {
      if (!composer) { renderer.render(scene, camera); return; }
      if (focusTarget) {
        const d = tmp.copy(focusTarget).applyMatrix4(camera.matrixWorldInverse).z; // view-space z (< 0)
        passes.bokeh.uniforms.focus.value = Math.max(0.5, -d);
      }
      composer.render(dt);
    },
    setSize(w, h) {
      if (!composer) return;
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    rebuild(q) { build(q); },
    dispose,
  };
}
