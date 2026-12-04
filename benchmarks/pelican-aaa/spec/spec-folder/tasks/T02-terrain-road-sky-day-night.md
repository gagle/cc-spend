# T02 Terrain, road, sky day-night
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
Procedural terrain with winding closed road, procedural sky shader with day-night cycle (sun, moon, stars), lights, fog, bike-following shadow camera; `world.js` composes them.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle` (D1). APIs D3: `terrain.js` (heightAt, createTerrain, createRoad), `sky.js`, `world.js`. Shaders D4: `sky.vert.glsl`, `sky.frag.glsl`. Shadows D7. Presets D6 via `getQuality()`.
Lake: reserve a basin (terrain dips below y=0 at a fixed area, e.g. centre (60,-50) r≈35) away from the road; T03 adds water at y=0.
## Instructions
1. `terrain.js`: value/simplex noise in JS (own code, no deps), fBm hills; road = CatmullRomCurve3 closed, ~12 control points, loop ~800 m; `heightAt` flattens to road height within width/2+2 m (smooth blend) and carves lake basin. Terrain mesh 400×400 segments-ish, vertex colours (grass/dirt/rock by slope), MeshStandardMaterial, receiveShadow. Road = ribbon mesh along curve, asphalt colour + centre dash via vertex colour or canvas texture, slightly above terrain.
2. `sky.js`: large sphere/BackSide ShaderMaterial: gradient by sun elevation, Rayleigh-ish horizon tint, sun disc + glow, moon disc (opposite sun), hashed stars fade in at night; uniforms `uSunDir`, `uMoonDir`, `uTime`. `update(hours)` moves sun on arc (06:00 rise, 18:00 set), sets sunLight intensity/colour, moonLight (blue, low), hemiLight, `scene.fog` colour = horizon colour. `renderer.toneMappingExposure` adjust night.
3. `world.js` per D3; temporary: main.js shows world with camera orbiting; hours from a constant 10.
4. Remove debug cube/shaders from T01 if unused; keep smoke test green.
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` pass; `bash tools/check.sh /tmp/pelican-T02.png` → `check ok`; Read PNG: hills, road, sky visible. Temporarily set hours 22 → stars + moon visible in a 2nd screenshot; restore.
Commit `feat: terrain, road, sky`.
## Forbidden and avoid
V1–V4, V6. No texture files.
## Report back
Evidence: SHA + check ok. `ST add Facts`: road length (m), lake centre/radius, `heightAt` cost note.
