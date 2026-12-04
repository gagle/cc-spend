# Pelican on a bicycle

This is an interactive 3D scene for the browser. A procedural pelican rides a procedural bicycle on a winding road. The road goes around a lake, through grass and trees. The scene uses Three.js 0.171.0.

There is no build step. `index.html` loads Three.js and its addons from a CDN with an import map. The code is ES modules in `src/`. The GLSL shaders are files in `src/shaders/`. The code makes all the art and all the sound. There are no texture, model, or audio files.

## Run

1. Start a static file server in the repository root:

   ```sh
   python3 -m http.server
   ```

2. Open `http://localhost:8000` in a browser that has WebGL 2.
3. Click the page or push a key. This starts the audio (browser autoplay rule).

You must have an internet connection. The browser gets Three.js from `cdn.jsdelivr.net`.

## Controls

| Input | Action |
|---|---|
| W / Arrow Up | Increase the pedaling speed |
| S / Arrow Down | Decrease the pedaling speed |
| A / Arrow Left | Steer to the left |
| D / Arrow Right | Steer to the right |
| C | Change between the chase camera and the free orbit camera |
| Mouse drag (orbit camera) | Turn the camera around the bicycle |
| Mouse wheel (orbit camera) | Zoom in and zoom out |
| Speed slider | Set the pedaling speed (0 to 12 m/s) |
| Time slider | Set the time of day (0 to 24 h). The sun, moon, stars, and lights change. |
| Quality list | Select the quality preset: low, medium, or high |
| Mute button | Stop or start the sound |

The HUD shows the speed (km/h), the distance, and the frames per second (FPS).

## Quality presets

`src/quality.js` (`PRESETS`) is the only source of these values. The browser keeps the last selection in `localStorage` (key `pelican.quality`). The default is `medium`. The URL query `?preset=low|medium|high` overrides the selection for one visit.

| Preset | Shadow map | Grass blades | Trees | Post-processing | Pixel ratio | Water reflection scale |
|---|---|---|---|---|---|---|
| low | 1024 | 50,000 | 120 | off (MSAA only) | 1 | 0.25 |
| medium | 2048 | 80,000 | 220 | on | min(dpr, 1.5) | 0.5 |
| high | 4096 | 150,000 | 350 | on | min(dpr, 2) | 1 |

Post-processing "on" adds SSAO (GTAO), depth of field (bokeh), bloom, and SMAA anti-aliasing.

## Performance

The target is 60 FPS on the medium preset. This target is not measured. The tests use a software renderer, and its FPS value is not correct for a real GPU. To do a check on your computer, select `medium` and read the FPS value in the HUD.

## Architecture

`src/main.js` loads the shaders, makes all the systems, and runs the frame loop.

### Modules (`src/`)

- `main.js`: Starts the application, preloads the shaders, makes all the systems, runs the `requestAnimationFrame` loop, and connects the HUD to the ride state.
- `renderer.js`: Makes the `WebGLRenderer` with ACES filmic tone mapping, sRGB output, and soft shadow maps. Sends resize events.
- `quality.js`: Keeps the quality presets, the current preset, and the change listeners.
- `shaders.js`: Gets the GLSL files at runtime and keeps them in a cache.
- `terrain.js`: Makes the procedural height field, the closed winding road, the road mesh, and the lake basin.
- `sky.js`: Makes the procedural sky dome, the sun light, the moon light, the hemisphere light, and the fog color for the day-night cycle.
- `water.js`: Makes the lake surface with waves and a planar reflection.
- `grass.js`: Makes the instanced grass blades (minimum 50,000) that move in the wind.
- `trees.js`: Makes the procedural trees in instanced buckets with 3 levels of detail.
- `world.js`: Puts together the terrain, road, sky, water, grass, trees, wind, and shadow light.
- `bicycle.js`: Makes the bicycle: tube frame, 2 wheels with 32 spokes each, tyres, crankset, chain, pedals, and a handlebar that steers. Wheel, crank, and chain motion follow the speed.
- `pelican.js`: Makes the pelican: sculpted body, long beak with a throat pouch, wings with instanced feathers, eyes, and legs that pedal with inverse kinematics. The head bobs, and the wings balance in turns.
- `merge.js`: Merges static meshes that have the same material to decrease the draw calls.
- `controls.js`: Reads the keyboard, and moves the chase camera and the orbit camera (OrbitControls addon).
- `hud.js`: Shows the HUD (speed, distance, FPS) and the control panel (sliders, quality, mute).
- `audio.js`: Makes the procedural WebAudio sound: wind noise and chain clicks.
- `postprocessing.js`: Makes the effect composer: render, GTAO (SSAO), bokeh depth of field, bloom, output, and SMAA.
- `particles.js`: Makes the dust from the wheels and the leaves that fall from the trees.

### Shaders (`src/shaders/`)

- `sky.vert.glsl`: Sky dome around the camera.
- `sky.frag.glsl`: Sky gradient, sunset tint, sun, moon, and stars.
- `water.vert.glsl`: Lake waves (sum of 4 sine waves).
- `water.frag.glsl`: Lake color, fresnel reflection, sun specular, shore foam, and fog.
- `grass.vert.glsl`: Grass blade shape and wind bend.
- `grass.frag.glsl`: Grass color, sun light, back light, and fog.
- `rim.vert.glsl`: Pelican rim overlay (plain and skinned meshes).
- `rim.frag.glsl`: Fresnel rim light (additive).
- `dust.vert.glsl`: Dust particle size and fade.
- `dust.frag.glsl`: Soft round dust sprite.

## Test

```sh
node --test
```

You do not have to install packages. The smoke test (`test/smoke.test.mjs`) does a check of these items:

- Each module and each shader file that the code imports is available.
- Each shader has `void main`.
- `index.html` loads `src/main.js`.
- Each module and shader that this README lists is available, and each file in `src/` is in this README.

`tools/check.sh <out.png>` opens the scene in headless Chrome, saves a screenshot, and fails if the console shows errors.
