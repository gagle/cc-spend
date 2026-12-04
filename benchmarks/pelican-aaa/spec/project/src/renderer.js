import * as THREE from 'three';

const resizeCallbacks = new Set();

export function onResize(cb) {
  resizeCallbacks.add(cb);
  return () => resizeCallbacks.delete(cb);
}

export function createRenderer(canvas, pixelRatio = Math.min(window.devicePixelRatio, 1.5)) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    for (const cb of resizeCallbacks) cb(w, h);
  });
  return renderer;
}
