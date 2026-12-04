# Pelican Ride

An interactive 3D browser scene made with Three.js: a procedural pelican rides a bicycle on a winding road
around a lake, through wind-blown grass, trees and falling leaves, with a full day-night cycle.

There is no build step. `index.html` loads Three.js 0.170 and its addons from a CDN with an import map.
The code is ES modules under `src/`. The GLSL shaders are separate files under `src/shaders/`.

## Run

```sh
python3 -m http.server
# open http://localhost:8000
```

Any static file server works. The page must come from a server (not `file://`), because the shaders load with `fetch`.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S` (or arrow up / down) | Increase / decrease the pedaling speed (`S` also brakes) |
| `A` / `D` (or arrow left / right) | Steer left / right. Release to let the rider hold the new line |
| `C` | Toggle the chase camera and the free orbit camera |
| Mouse drag / wheel | Orbit camera: rotate / zoom |
| `M` | Mute / unmute |
| Pedaling speed slider | Target speed (0–45 km/h) |
| Time of day slider | Set the time (the clock also advances one in-game hour per real minute) |
| Quality select | `low`, `medium` (default), `high` |
| Mute button | Mute / unmute the procedural audio |

The audio starts on the first key press or click (browser autoplay policy).

## Quality presets

| Preset | Shadow map | Grass blades | Post-processing | Resolution | Reflection |
| --- | --- | --- | --- | --- | --- |
| low | 1024 | 50 000 | off | 1.0× | 0.25× |
| medium | 2048 | 90 000 | bloom, SSAO, DOF, SMAA | up to 1.25× | 0.4× |
| high | 4096 | 180 000 | bloom, SSAO, DOF, SMAA | up to 2× | 0.6× |

The target is 60 fps on the medium preset.

## Architecture

`src/main.js` loads the shaders, builds every system, and runs the frame loop:
input → bike physics → bicycle and pelican animation → sky → camera → world (grass, trees, particles)
→ water reflection → post-processing → HUD and audio.

One line per module:

- `src/main.js` — entry point: loads shaders, creates the systems, runs the frame loop.
- `src/renderer.js` — WebGL renderer: sRGB output, ACES tone mapping, PCF soft shadows, pixel ratio per preset.
- `src/quality.js` — the low / medium / high presets (shadow map size, grass count, post-processing, resolution).
- `src/shaders.js` — fetches every GLSL file in `src/shaders/` at startup and serves the sources by name.
- `src/noise.js` — seeded random numbers, 2D simplex noise, fbm, ridged noise, math helpers.
- `src/geometry.js` — geometry helpers: oriented cylinders, updatable elliptic tapered tubes, gear shapes.
- `src/terrain.js` — heightfield with lake basin and mountains, closed winding road, road distance field, terrain and road meshes, heightfield texture for the shaders.
- `src/sky.js` — day-night cycle: procedural sky dome, sun/moon directional light with a shadow frustum that follows the bike, fog, PMREM image-based lighting.
- `src/water.js` — lake mesh with a custom shader and a planar reflection from a mirrored camera with an oblique clip plane.
- `src/grass.js` — wind-animated grass: up to 180 000 instanced blades on a tile that wraps around the player.
- `src/trees.js` — oak and pine trees with three levels of detail each, instanced, re-bucketed by camera distance.
- `src/particles.js` — dust from the rear wheel (custom point-sprite shader) and instanced falling leaves.
- `src/world.js` — assembles terrain, road, water, trees, grass and particles; computes the wind.
- `src/bicycle.js` — the bicycle: tube frame, 36-spoke wheels with tyres, crankset, cassette, derailleur, animated chain, steering, headlight.
- `src/pelican.js` — the pelican: sculpted body, S-neck, beak and throat pouch, eyes, instanced feathers, IK legs, head bob, balancing wings, fresnel rim overlay.
- `src/player.js` — bike motion: kinematic bicycle model, pure-pursuit road following, player steering, terrain pitch, lean.
- `src/camera.js` — chase camera and orbit camera (OrbitControls) that follows the bike.
- `src/controls.js` — keyboard input and the on-screen sliders, quality select and mute button.
- `src/audio.js` — WebAudio procedural sound: wind, chain whir, freewheel ticks, tyre roll.
- `src/hud.js` — HUD (speed, distance, FPS, time, camera mode) and the loading screen.
- `src/postprocessing.js` — HDR scene target with depth → SSAO → depth of field → bloom → SMAA → tone-mapped output.
- `src/style.css` — HUD, control panel and loading screen styles.

Shaders (`src/shaders/`):

- `sky.vert.glsl`, `sky.frag.glsl` — sky gradient, sun disk, moon with phase, twinkling stars, clouds.
- `water.vert.glsl`, `water.frag.glsl` — wave normals, distorted reflection, fresnel, depth colour, shore foam, sun glint.
- `grass.vert.glsl`, `grass.frag.glsl` — blade placement from the heightfield, wind gusts, bike push-away, translucency.
- `rim.vert.glsl`, `rim.frag.glsl` — additive fresnel rim light on the pelican.
- `dust.vert.glsl`, `dust.frag.glsl` — soft dust sprites.
- `fullscreen.vert.glsl`, `ssao.frag.glsl`, `ao_composite.frag.glsl`, `dof.frag.glsl` — custom post-processing passes.

## Test

```sh
node --test
```

The smoke test needs no install. It checks that:

- `index.html` loads `src/main.js` as a module, and the import map provides `three` and `three/addons/`;
- every module in the import graph from `src/main.js` exists, and every bare import is in the import map;
- every shader file that the code references exists, and every shader file is in use;
- every shader has a `void main`.

## Debug

`window.__pelican` gives access to the renderer, scene, camera, player, bicycle, pelican, world, sky and post-processing
from the browser console.
