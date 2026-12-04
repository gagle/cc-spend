# Context
## Read first
D1 branch `feat/pelican-bicycle` in REPO, local commits only, no push (F2)
D2 three@0.171.0 jsdelivr import map (F5)
D3 module APIs fixed here → tasks code against them, never rename
D4 shaders fetched at runtime via `src/shaders.js` `loadShader('<file>.glsl')`; every file in `src/shaders/` = full shader with `void main`
D6 presets table = single source in `src/quality.js`
V1 no npm install, no package.json deps, no bundler
V2 never commit `.tokensave/`
REPO = /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work

## Request
Build an AAA-quality interactive 3D browser game scene of a pelican riding a bicycle with Three.js.

Project: no build step. `index.html` loads Three.js (and its addons) from a CDN with an import map, and the code is
ES modules under `src/` (one module per system: renderer, world, pelican, bicycle, controls, audio, HUD, post-processing,
quality settings). GLSL shaders live in their own files under `src/shaders/`. It runs from any static file server
(`python3 -m http.server`).

Scene and art:

- High-poly procedural pelican: sculpted body, long beak with a throat pouch, wings with instanced feathers, eyes,
  articulated legs that pedal with inverse kinematics; the head bobs and the wings balance in turns.
- Detailed bicycle: tube frame, two wheels with at least 32 spokes each, tyres, crankset, chain, pedals, handlebar
  that steers; wheel, crank and chain motion synced to the speed.
- World: procedural terrain with a winding road the bike follows, a lake, trees with level of detail, at least 50,000
  wind-animated grass blades (instanced, custom shader), dust particles from the wheels, falling leaves.
- Custom shaders: water with reflections and waves, grass wind, procedural sky with a day-night cycle (sun, moon,
  stars), fresnel rim light on the pelican.
- Lighting and rendering: PBR materials, soft shadows (cascaded or high-resolution shadow maps), fog, tone mapping;
  post-processing with bloom, SSAO, depth of field and anti-aliasing.

Play:

- Keyboard: W/S speed, A/D steer, C toggles the chase camera and a free orbit camera (mouse to rotate, wheel to zoom).
- On-screen controls: pedaling speed slider, time-of-day slider, quality preset (low, medium, high: shadow map size,
  grass count, post-processing on/off), mute.
- HUD: speed, distance, FPS.
- Audio: WebAudio procedural wind and chain sounds.
- Target 60 fps on the medium preset.

Deliver also a `README.md` (controls, architecture, one line per module) and a smoke test that `node --test` runs with
no install: every module and shader file the code imports exists, every shader has a `void main`, and `index.html`
loads `src/main.js`.

## Repos and state
REPO /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work · git worktree · detached HEAD 2e015eb379e165beef80cc2d0a86904bebfd5621 · local `main` exists · no remote

## Rules
Allowed: create files in REPO, local commits on `feat/pelican-bicycle` ← user asked to build («Build an AAA-quality interactive 3D browser game scene»)
Forbidden: push, remote, npm install, build tools, files outside REPO except spec folder
No user-authorized gates.
Prose (README, spec): ASD-STE100 Simplified Technical English ← user CLAUDE.md

## Facts
F1 (2026-12-04) REPO empty: tracked files none ← `git ls-files` empty; only `.tokensave/` + `.git` file
F2 (2026-12-04) no git remote ← `git remote -v` empty
F3 (2026-12-04) node v26.13.1, Python 3.14.7 ← `node --version`, `python3 --version`
F4 (2026-12-04) Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` → headless screenshots possible
F5 (2026-12-04) `https://cdn.jsdelivr.net/npm/three@0.171.0/examples/jsm/postprocessing/GTAOPass.js` → HTTP/2 200
F6 (2026-12-04) `.tokensave/` ignored ← `.git/info/exclude:7`
F7 `node --test` (no args) finds `**/*.test.mjs` → test file `test/smoke.test.mjs`, no package.json needed
F8 (2026-12-04) three@0.171.0 has no core THREE.Timer → main.js uses THREE.Clock; check.sh adds --user-data-dir=<tmp> --no-first-run --no-default-browser-check to step-7 flags; console.error shows as INFO:CONSOLE line with 'Error:' text → grep -i error catches it (negative test verified)
F9 (2026-12-04) smoke test 5 tests; shader-ref regex = quoted '<name>.glsl' literals in src/**/*.js → keep shader names as string literals
F10 (2026-12-04) road loop length 846.7 m (closed CatmullRomCurve3, 12 ctrl radii 120–156, centripetal), width 4; road y 2.5–8.9 m, max grade 8.2 %; min road→lake-centre 81.9 m
F11 (2026-12-04) lake: `LAKE` export in terrain.js = centre (30,-25) r 35 depth 4; shore y=0 at r exactly; terrain ≥ 0 everywhere else (0 grid points below 0 outside r) → T03 water plane at y=0, circle r≈36
F12 (2026-12-04) heightAt ≈ 0.24 µs/call in node (fbm + spatial-hash road lookup, 8 m cells) → 160801 terrain verts in ~40 ms; safe per-frame for bike/camera, fine for 150k grass placement at load
F13 (2026-12-04) leaf clumps for T07: `trees.leafClumps` (also `trees.userData.leafClumps`) = Vector3[] world centres of level-0 broadleaf clumps; world getter `world.trees`; medium 770 clumps / 220 trees
F14 (2026-12-04) T03 extra exports: water.js `WATER_SHADERS`, water `{mesh, uniforms, hidden[], renderTarget, update, setQuality}` (hidden = objects skipped in reflection; grass in it); grass.js `GRASS_SHADERS`, `rng(seed)` mulberry32, grass `{mesh: Group of chunk Meshes, count, uniforms, update, dispose}`; trees.js `TREE_LOD`=[0,30,80]; world adds `water`, `wind` (Vector2), getters `grass`, `trees`; updaters ctx gets `wind`; water.update runs last in world.update
F15 (2026-12-04) main.js: renderer.info.autoReset=false, reset each frame; frame 5 logs `frame stats quality <q> calls <n> triangles <n>` (incl. shadow + reflection passes); medium lake view: 288 calls, 925631 triangles
F16 (2026-12-04) main.js temporary camera looks over the lake from shore (LAKE.radius+16 m, +4.5 m); T06 replaces it
- F17 (2026-12-04) bike-local (bicycle.js, +Z fwd, right=-X, ground y=0): seat Object3D (0, 0.968, -0.301); pedal circle centre = BB (0, 0.27, -0.09), crank 0.17 m, pedal markers x ±0.115 (L=+X), pedals stay level; gripL (+0.2, 0.856, 0.432), gripR (-0.2, 0.856, 0.432) at rest (children of steering group, move with steer); wheelbase 1.0 (axles z ±0.5); extra exports: bike.pedalCentre, bike.crankLength, WHEEL_RADIUS, SPOKES_PER_WHEEL=32, MAX_STEER=0.5
- F18 (2026-12-04) bike.update steer = normalized -1..1, >0 = turn right (yaw -steer*0.5 rad about head axis 72°); crankAngle getter; bike triangles 31532 (2×32 spokes InstancedMesh, 100 chain links InstancedMesh); road ribbon surface = road.sample(s).pos.y + 0.06 → place bike group at that y
- F19 (2026-12-04) main.js temp (T04): bike rides road at 5 m/s, steer sin(t), close side camera at road normal 2.1 m; medium frame 224 calls 773318 triangles; T06 replaces camera/riding
- F20 (2026-12-04) (2026-12-04) T05 WIP: pelican.js exports PELICAN_SHADERS (rim.vert/frag.glsl), createPelican(bike) adds extra {ikMaxError getter, rimMaterial, rims}; main.js does bike.group.add(pelican.group) (group space = bike-local; update() copies bike transform if not parented); pelican triangles 115958; medium frame 343 calls, 1044440 tris; no bike API change needed
- F21 (2026-12-04) T05 IK log text = 'pelican IK max deviation' (word 'error' trips tools/check.sh console filter); logged at frame 5. Headless check gives ~10 frames, dt clamp 0.1 → sim time ≈1 s; +0.5 s budget → crank 1.131 vs 0.566 rad. Script copies outside tools/ must set REPO explicitly.
- F22 (2026-12-04) T06: main.js state {s, offset, speed, targetSpeed, steer, distance, hours} on window.__pelican.state (+controls, hud, audio); rolling start 6 m/s; camera updated inside controls.update(dt, bike.group) after bike pose → T07 post must render after it; extras additive to D3: controls.toggleMode/onModeChange/orbit, hud.setQuality(name), createHUD(handlers, {maxSpeed, hours}), audio.update({coasting}); medium frame 407 calls 1100496 tris; no world API added (world.setQuality existed)
- F23 (2026-12-04) T07: draw calls (renderer.info, frame 5, all passes incl. shadow + water reflection): low (post off) 292 / 1.09M tris; medium base 288 (post off), with post 558 / 1.77M; high 558 / 1.94M. Before perf pass medium base 406. Memory after medium→low→high→medium: geometries 155→155, textures 27→25 (stable). check.sh: optional 2nd arg query (e.g. '?preset=low', '?qaswitch'), env BUDGET=virtual ms. src/merge.js mergeStaticMeshes(root, keep) used by bicycle. Grass CHUNK 80 m. PARTICLE_SHADERS preloaded in main.

## Assumptions
A1 ASSUMED headless Chrome WebGL = SwiftShader/software → FPS there ≠ real GPU FPS; use only for errors + screenshots

## Decisions
D1 branch `feat/pelican-bicycle` from 2e015eb, one local branch = one "MR"; no remote → no MR URL (F2)
D2 import map: `"three": "https://cdn.jsdelivr.net/npm/three@0.171.0/build/three.module.js"`, `"three/addons/": "https://cdn.jsdelivr.net/npm/three@0.171.0/examples/jsm/"` (F5); rejected unpkg (slower), latest tag (non-reproducible)
D3 module APIs (files under REPO/src/):
- `main.js` boot: loads shaders, builds all systems, rAF loop, wires HUD ↔ state
- `renderer.js` `createRenderer(canvas)` → WebGLRenderer(antialias), `ACESFilmicToneMapping`, `SRGBColorSpace`, `PCFSoftShadowMap`, resize listener; `onResize(cb)`
- `quality.js` `PRESETS`, `getQuality()` → preset obj + `name`, `setQuality(name)`, `onQualityChange(cb)`; localStorage key `pelican.quality`, default `medium`
- `shaders.js` `loadShader(file)` → fetch text of `new URL('./shaders/'+file, import.meta.url)`; `preloadShaders(files[])`
- `terrain.js` `heightAt(x,z)`, `createTerrain(road)` → Mesh; road `createRoad()` → `{curve: CatmullRomCurve3 closed, length, width: 4, sample(s)→{pos,tangent,normal}, distanceTo(x,z)}`
- `sky.js` `createSky(scene)` → `{update(hours), sunDir, sunLight, moonLight, hemiLight, isNight}`; shaders `sky.vert.glsl`, `sky.frag.glsl`
- `water.js` `createWater(renderer, scene, quality)` → `{mesh, update(t, camera)}`; shaders `water.vert.glsl`, `water.frag.glsl`
- `grass.js` `createGrass(count, road)` → `{mesh, update(t, windDir)}`; shaders `grass.vert.glsl`, `grass.frag.glsl`
- `trees.js` `createTrees(count, road)` → Group of `THREE.LOD` (3 levels)
- `world.js` `createWorld(scene, renderer, quality)` → `{road, heightAt, sky, update(dt, {hours, bikePos, camera, time})}`; composes terrain/road/sky/water/grass/trees/particles
- `bicycle.js` `createBicycle()` → `{group, update(dt,{speed, steer}), getPedalWorld('L'|'R')→Vector3, seat: Object3D, gripL, gripR: Object3D, crankAngle, wheelRadius: 0.34}`
- `pelican.js` `createPelican(bike)` → `{group, update(dt,{speed, steer, time})}`; shaders `rim.vert.glsl`, `rim.frag.glsl`
- `controls.js` `createControls(camera, dom)` → `{input:{targetSpeed, steer}, mode:'chase'|'orbit', update(dt, bikeGroup)}`; OrbitControls addon
- `hud.js` `createHUD(handlers{onSpeed,onTime,onQuality,onMute})` → `{update({speed, distance, fps}), setSpeed(v), setTime(h)}`
- `audio.js` `createAudio()` → `{start(), update({speed, cadence}), setMuted(b)}`
- `postprocessing.js` `createPost(renderer, scene, camera, quality)` → `{render(dt, focusTarget), setSize(w,h), rebuild(quality)}`
- `particles.js` `createDust(scene)`, `createLeaves(scene, trees)` → `{update(dt, ctx)}`
D4 shaders: runtime fetch (no build step); naming `<system>.vert.glsl` / `<system>.frag.glsl`; each a full GLSL shader for `ShaderMaterial` with `void main`; no chunk-only files; fog via `#include <fog_pars_*>` + `fog: true` allowed
D5 rim light = additive overlay: pelican body/head meshes get a 2nd mesh, same geometry, `ShaderMaterial` rim shaders, `AdditiveBlending`, `depthWrite:false`; keeps PBR `MeshStandardMaterial`/`MeshPhysicalMaterial` base; rejected onBeforeCompile (chunk file has no `void main`, breaks D4)
D6 PRESETS: low `{shadowMapSize:1024, grassCount:50000, treeCount:120, post:false, pixelRatio:1, waterRT:0.25}` · medium `{2048, 80000, 220, post:true, pixelRatio:min(dpr,1.5), waterRT:0.5}` · high `{4096, 150000, 350, post:true, pixelRatio:min(dpr,2), waterRT:1}`; grass ≥ 50000 on every preset (request «at least 50,000»)
D7 shadows = 1 DirectionalLight, high-res map, shadow camera follows bike (±40 m box), PCFSoftShadowMap; rejected CSM addon (ShaderMaterial grass/water not compatible)
D8 riding: bike moves along road curve by arc length s += speed·dt; A/D sets lateral offset in ±1.5 m + handlebar angle + lean (≤ 0.25 rad); W/S changes targetSpeed 0..12 m/s step; slider = same targetSpeed; HUD km/h
D9 drivetrain: wheel ω = speed / 0.34; crank ω = wheel ω / 2.6; chain texture/link offset = crank angle · chainring radius
D10 post: EffectComposer → RenderPass → GTAOPass (medium half res, high full) → BokehPass (focus = camera→bike distance) → UnrealBloomPass → OutputPass → SMAAPass; preset `post:false` → `renderer.render` + MSAA
D11 audio starts on first keydown/pointerdown (autoplay policy); wind = filtered noise, gain ∝ speed; chain = periodic clicks at cadence
D12 smoke test parses with regex: static `import … from './x'`, `import './x'`, `import('./x')`; every `'<name>.glsl'` string literal in src/**/*.js → `src/shaders/<name>.glsl` exists; every `src/shaders/*.glsl` has `void main`; `index.html` has `<script type="module" src="./src/main.js">` (or `src/main.js`)
D13 every task ends: `node --test` passes + headless Chrome screenshot, no console errors (cmd in each task file); commit on D1 branch
D14 (2026-12-04) sync shader access: shaders.js adds `getShader(file)` (throws if not preloaded); modules export shader list (e.g. `SKY_SHADERS` in sky.js) → main.js preloads them before createWorld; keeps D3 sync signatures
D15 (2026-12-04) extra exports (additive to D3): terrain.js `createRoadMesh(road)`, `LAKE`, `fbm`, `perlin`, road.`nearest(x,z)`→{dist,y,s}; road.sample(s).normal points to the right of travel; sky has `mesh`, `uniforms`, `moonDir`, `exposure`; world has `setQuality(q)`, `updaters[]` (push (dt,ctx)=>{} for later systems), `terrain`, `roadMesh`
- D16 (2026-12-04) trees amended (perf, R1): createTrees returns Group of InstancedMesh buckets (variant × LOD level × part, ≤ 30 calls) + group.update(camera) CPU LOD (re-bucket when camera moves > 2 m; switch 30/80 m × √s); replaces 'Group of THREE.LOD' in D3; leafClumps/userData.count kept, userData.requested = asked count (world rebuild check)
- D17 (2026-12-04) post perf: Bokeh reuses GTAO G-buffer DepthTexture (DEPTH_PACKING 0, own depth pass skipped); createPost 5th opts {gbufferHidden: () => Object3D[]} hides grass (custom instancing breaks under override material) + sky in G-buffer

## Tried
## Avoid
V1 no npm install, no package.json deps, no bundler, no TypeScript
V2 never `git add -A` blind: `.tokensave/` excluded (F6), still add paths explicitly
V3 no `three/examples/jsm` path without import map key `three/addons/` (D2)
V4 no external textures/models/audio files: all procedural
V5 do not trust headless FPS (A1)
V6 no `onBeforeCompile` shader chunks in separate files (D5)

## Risks and follow-ups
R1 60 fps on medium only verifiable on real GPU by user; tasks report draw calls + triangle count (`renderer.info`) instead
R2 no remote → push/MR out of scope
R3 (2026-12-04) draw calls ~288 at medium, mostly tree LOD level 2 meshes (1 per tree) → if FPS low, merge far trees into InstancedMesh; grass ShaderMaterial gets no shadows (D7)
- R3 (2026-12-04) Perf hotspots (T07): G-buffer scene pass ~+250 calls on medium/high (pelican 54 meshes + bike ~60 + shadows); pelican meshes not merged (pouch geometry rewritten per frame; eyes 5 meshes each); GTAO full res on high costly; 60 fps not verified (headless SwiftShader, R1) → user check on real GPU

## Open questions
