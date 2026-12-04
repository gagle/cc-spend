// Entry point: loads shaders, builds every system and runs the frame loop.
import * as THREE from 'three';
import { loadShaders } from './shaders.js';
import { createRenderer, applyRendererQuality } from './renderer.js';
import { getPreset } from './quality.js';
import { Sky } from './sky.js';
import { World } from './world.js';
import { Bicycle } from './bicycle.js';
import { Pelican } from './pelican.js';
import { Player } from './player.js';
import { CameraRig } from './camera.js';
import { Controls } from './controls.js';
import { AudioSystem } from './audio.js';
import { HUD, setLoading, hideLoading, showError } from './hud.js';
import { PostProcessing } from './postprocessing.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function start() {
  setLoading(0.05, 'Loading shaders…');
  await loadShaders((p) => setLoading(0.05 + p * 0.25));

  const canvas = document.getElementById('scene');
  const renderer = createRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2500);

  setLoading(0.35, 'Sculpting terrain…');
  await nextFrame();
  const sky = new Sky(renderer, scene);
  const world = new World(scene, sky);

  setLoading(0.7, 'Building the bicycle and the pelican…');
  await nextFrame();
  const bike = new Bicycle();
  const pelican = new Pelican(sky);
  bike.group.add(pelican.group);
  bike.group.rotation.order = 'YXZ';
  scene.add(bike.group);

  const player = new Player(world.terrain);
  const rig = new CameraRig(camera, canvas, world.terrain);
  const post = new PostProcessing(renderer, scene, camera);
  const audio = new AudioSystem();
  const hud = new HUD();

  let qualityName = 'medium';
  const resize = () => {
    const preset = getPreset(qualityName);
    applyRendererQuality(renderer, preset);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    post.setSize();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    world.water.setSize(size.x, size.y);
  };
  const applyQuality = (name) => {
    qualityName = name;
    const preset = getPreset(name);
    sky.setShadowMapSize(preset.shadowMapSize);
    world.applyQuality(preset);
    post.configure(preset);
    resize();
  };

  let timeOfDay = 9;
  const controls = new Controls({
    onCamera: () => rig.toggle(),
    onQuality: applyQuality,
    onMute: () => {
      audio.init();
      return audio.toggleMute();
    },
    onTime: (h) => {
      timeOfDay = h;
      sky.setTime(h);
    },
    onFirstInteraction: () => audio.init(),
  });
  applyQuality(qualityName);
  window.addEventListener('resize', resize);

  setLoading(0.9, 'Compiling shaders…');
  await nextFrame();
  sky.refreshEnvironment();
  renderer.compile(scene, camera);

  const clock = new THREE.Clock();
  const headWorld = new THREE.Vector3();
  let prevWheel = 0, prevCrank = 0;

  // Debug/inspection handle for automated checks.
  window.__pelican = { renderer, scene, camera, player, bike, pelican, world, sky, post, rig, controls };

  function frame() {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    controls.update(dt);

    // Day-night cycle advances one in-game hour per real minute.
    timeOfDay = (timeOfDay + dt / 60) % 24;
    if (!controls.timeDragging) sky.setTime(timeOfDay);
    controls.setTimeDisplay(timeOfDay, sky.formatTime());

    player.update(dt, { targetSpeed: controls.targetSpeed, steer: controls.steer, braking: controls.braking });
    bike.group.position.copy(player.position);
    bike.group.rotation.set(player.pitch, player.heading, player.lean, 'YXZ');
    bike.update(dt, player.speed, player.pedaling, player.steer, 1 - sky.dayFactor);
    pelican.update(dt, { crank: bike.crankAngle, speed: player.speed, steer: player.steer, lean: player.lean, bike });

    sky.update(dt, player.position);
    rig.update(dt, player);
    camera.updateMatrixWorld();

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    world.update(dt, {
      player,
      bikeGroup: bike.group,
      camera,
      cameraMode: rig.mode,
      orbitTarget: rig.orbit.target,
      viewportHeight: size.y,
    });

    pelican.head.getWorldPosition(headWorld);
    post.focusDistance = camera.position.distanceTo(headWorld) * 0.85 + camera.position.distanceTo(player.position) * 0.15;
    world.water.update(renderer, camera);
    post.render(dt);

    hud.update(dt, { speed: player.speed, distance: player.distance, timeLabel: sky.formatTime(), cameraMode: rig.mode });
    const wheelRate = dt > 0 ? (bike.wheelAngle - prevWheel) / dt : 0;
    const crankRate = dt > 0 ? (bike.crankAngle - prevCrank) / dt : 0;
    prevWheel = bike.wheelAngle;
    prevCrank = bike.crankAngle;
    audio.update(dt, { speed: player.speed, wheelRate, crankRate, pedaling: player.pedaling, wind: world.wind, offRoad: player.offRoad });
  }

  setLoading(1, 'Ready');
  hideLoading();
  renderer.setAnimationLoop(frame);
}

start().catch((err) => {
  console.error(err);
  showError(err);
});
