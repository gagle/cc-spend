import * as THREE from 'three';
import { getShader } from './shaders.js';
import { LAKE, heightAt } from './terrain.js';

// Shader files used by this module (main.js preloads them).
export const WATER_SHADERS = ['water.vert.glsl', 'water.frag.glsl'];

const SIZE = (LAKE.radius + 3) * 2; // m, square plane; fragments outside the shore are discarded
const SEGMENTS = 128;

/**
 * Lake surface at y = 0 with planar reflection (mirror camera about y = 0) and Gerstner/sine waves.
 * update(t, camera) renders the reflection pass, then the main pass sees the result.
 */
export function createWater(renderer, scene, quality) {
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  // Per-vertex water depth (shore foam, shallow colour, wave damping).
  const pos = geo.attributes.position;
  const depth = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) depth[i] = -heightAt(pos.getX(i) + LAKE.x, pos.getZ(i) + LAKE.z);
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));

  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
  rt.texture.generateMipmaps = false;

  const textureMatrix = new THREE.Matrix4();
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 },
    uReflection: { value: null },
    uTextureMatrix: { value: null },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uDeep: { value: new THREE.Color(0.006, 0.04, 0.05) },
    uShallow: { value: new THREE.Color(0.06, 0.18, 0.16) },
    uSkyLight: { value: 1 },
    uRadius: { value: LAKE.radius + 0.6 },
    uCenter: { value: new THREE.Vector2(LAKE.x, LAKE.z) },
  }]);
  uniforms.uReflection.value = rt.texture;
  uniforms.uTextureMatrix.value = textureMatrix;

  const material = new THREE.ShaderMaterial({
    vertexShader: getShader('water.vert.glsl'),
    fragmentShader: getShader('water.frag.glsl'),
    uniforms,
    fog: true,
    transparent: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'water';
  mesh.position.set(LAKE.x, 0, LAKE.z);
  mesh.renderOrder = 1;
  scene.add(mesh);

  // Objects the reflection pass skips (grass: too small to read in the mirror, costly).
  const hidden = [];

  const mirrorCam = new THREE.PerspectiveCamera();
  const camPos = new THREE.Vector3(), target = new THREE.Vector3(), lookDir = new THREE.Vector3();
  const plane = new THREE.Plane(), clipPlane = new THREE.Vector4(), q = new THREE.Vector4();
  const bufSize = new THREE.Vector2();
  let scale = quality.waterRT;

  function resize() {
    renderer.getDrawingBufferSize(bufSize);
    const w = Math.max(64, Math.round(bufSize.x * scale)), h = Math.max(64, Math.round(bufSize.y * scale));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
  }

  function renderReflection(camera) {
    camera.updateMatrixWorld();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    if (camPos.y <= 0.05) return; // camera under or at the surface: keep last frame

    // Mirror position, look target and up about the plane y = 0.
    camera.getWorldDirection(lookDir);
    target.copy(camPos).add(lookDir);
    mirrorCam.position.set(camPos.x, -camPos.y, camPos.z);
    mirrorCam.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirrorCam.up.y *= -1;
    mirrorCam.lookAt(target.x, -target.y, target.z);
    mirrorCam.near = camera.near; mirrorCam.far = camera.far;
    mirrorCam.fov = camera.fov; mirrorCam.aspect = camera.aspect;
    mirrorCam.updateMatrixWorld();
    mirrorCam.updateProjectionMatrix();

    // World → reflection texture UV.
    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    textureMatrix.multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);

    // Oblique near plane = water plane (skips geometry under the surface). Lengyel's method.
    plane.set(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(mirrorCam.matrixWorldInverse);
    clipPlane.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = mirrorCam.projectionMatrix.elements;
    q.x = (Math.sign(clipPlane.x) + p[8]) / p[0];
    q.y = (Math.sign(clipPlane.y) + p[9]) / p[5];
    q.z = -1;
    q.w = (1 + p[10]) / p[14];
    clipPlane.multiplyScalar(2 / clipPlane.dot(q));
    p[2] = clipPlane.x; p[6] = clipPlane.y; p[10] = clipPlane.z + 1; p[14] = clipPlane.w;

    resize();
    const prevRT = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // the main pass already rendered (or will render) shadows
    mesh.visible = false;
    const vis = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(prevRT);
    hidden.forEach((o, i) => { o.visible = vis[i]; });
    mesh.visible = true;
    renderer.shadowMap.autoUpdate = prevShadow;
  }

  return {
    mesh,
    uniforms,
    hidden,
    renderTarget: rt,
    update(t, camera) {
      uniforms.uTime.value = t;
      if (camera) renderReflection(camera);
    },
    setQuality(q2) { scale = q2.waterRT; resize(); },
  };
}
