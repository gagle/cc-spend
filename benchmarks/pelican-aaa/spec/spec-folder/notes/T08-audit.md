# T08 audit: Request → evidence (2026-12-04, commit e9867ce)
GAP count: 0
## Project
no build, import map CDN → index.html:8 importmap, three@0.171.0 (D2)
ES modules one per system → src/{renderer,world,pelican,bicycle,controls,audio,hud,postprocessing,quality}.js + terrain/sky/water/grass/trees/particles/merge/shaders/main
shaders own files → src/shaders/*.glsl (10), runtime fetch src/shaders.js:loadShader/getShader
static server → tools/check.sh python3 -m http.server → check ok
## Pelican
sculpted body, pouch → pelican.js:172 pouch mesh, :38 pouch material
instanced feathers → pelican.js:213 featherGeometry, :308; wings :429
eyes → pelican.js:397
IK legs → pelican.js:257 solveTwoBone; console 'pelican IK max deviation 0.000 cm'
head bob → pelican.js:579-583; wings balance → pelican.js:624 open ∝ steerS; body lean :578
## Bicycle
spokes ≥ 32 each → bicycle.js:10 SPOKES_PER_WHEEL=32 (2 wheels)
tube frame, tyres, crankset, chain, pedals → bicycle.js createBicycle; chain :151 path, :350 links
steering handlebar → bicycle.js:437 steerYaw.rotation.y
wheel/crank/chain synced → bicycle.js:426-435 (wheelAngle=∫speed/R, crank=wheel/2.6, placeChain(-crank·R))
## World
terrain + winding road followed → terrain.js:85 createRoad, :229 createTerrain; main.js state.s
lake → terrain.js:9 LAKE, water.js
trees LOD → trees.js:7 TREE_LOD=[0,30,80], 3 levels :122, group.update CPU LOD (D16)
grass ≥ 50000 every preset → quality.js PRESETS low 50000 / medium 80000 / high 150000; grass.js:43 instanced ShaderMaterial
dust from wheels → particles.js:14 createDust; main.js:174
falling leaves → particles.js:130 createLeaves; main.js:175
## Shaders
water reflection + waves → water.js:12 planar reflection; water.vert.glsl 4 sine waves; water.frag.glsl fresnel
grass wind → grass.vert.glsl uWindDir/uTime
sky day-night sun+moon+stars → sky.frag.glsl:1, :31 stars(), :74 moon; sky.js:55 moonLight; HUD time slider
rim fresnel → rim.frag.glsl:13 pow(1-ndv, uRimPower)
## Rendering
PBR → MeshStandard/MeshPhysical (bicycle.js:46-51, pelican.js:36-48)
soft shadows high-res → renderer.js PCFSoftShadowMap; world.js:56 mapSize = preset 1024/2048/4096 (D7)
fog → sky.js:62 THREE.Fog, colour :108; fog in grass/water/dust shaders
tone mapping → renderer.js:15 ACESFilmicToneMapping; OutputPass
bloom/SSAO/DOF/AA → postprocessing.js:4-8 GTAOPass, BokehPass, UnrealBloomPass, SMAAPass; post off → MSAA
## Play
W/S A/D C → controls.js:14-15, :65; orbit mouse/wheel → controls.js:33 OrbitControls
sliders speed/time, quality, mute → hud.js:44,46,48,50
HUD speed/distance/FPS → hud.js:38-40
audio wind + chain → audio.js:42 wind bandpass noise, :85 chain clicks; mute audio.js:129 setMuted
60 fps medium → not measurable headless (R1, A1); README says target + HUD FPS check
## Deliverables
README controls + architecture one line per module → README.md; test checks it
smoke test → test/smoke.test.mjs 6 tests pass (imports, shader refs, void main, index.html main.js, README list); negative check: drop merge.js line → fail 'files not in README: merge.js'
headless → /tmp/pelican-T08.png check ok; medium post 558 calls 1771077 tris
