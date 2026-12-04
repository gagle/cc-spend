# T07 Post-processing, particles, presets
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
`postprocessing.js` (bloom, SSAO, DOF, AA), `particles.js` (wheel dust, falling leaves), full preset wiring, perf pass toward 60 fps medium.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle`. Post chain D10 (addons under `three/addons/postprocessing/`: EffectComposer, RenderPass, GTAOPass, BokehPass, UnrealBloomPass, OutputPass, SMAAPass; F5 confirms GTAOPass on CDN). Presets D6. API D3 `createPost`, `createDust`, `createLeaves`. Leaf-clump positions from T03 (`ST show F`). R1 perf.
## Instructions
1. postprocessing.js per D10; OutputPass does tone mapping → RenderPass must not double tone-map (renderer tone mapping applies only in OutputPass path; check OutputPass docs in addon source). Bokeh focus = camera→bike distance each frame, subtle aperture. Bloom threshold ~0.85 so only sun/specular glow. `setSize` on resize; `rebuild` on quality change; `post:false` → plain render.
2. particles.js dust: Points pool (~400) with own ShaderMaterial (`dust.vert.glsl`/`dust.frag.glsl`, soft round sprite, size attenuation, fade), emit at rear/front wheel contact ∝ speed, drift + gravity, colour from road. Leaves: InstancedMesh (~150–300) small curved quads, spawn near tree canopies near camera, fall with flutter (sin sway, spin), rest on ground then recycle.
3. Preset wiring complete: shadow size, grass count, post on/off, pixel ratio, water RT, tree count; switching at runtime no leak (`renderer.info.memory` stable after 3 switches).
4. Perf: freeze static matrices (`matrixAutoUpdate=false`), share materials, check draw calls; medium target draw calls < 300 (record). Add `?preset=low|medium|high` URL override for checks.
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` pass; `bash tools/check.sh /tmp/pelican-T07.png` → `check ok` for URL default and for `?preset=low` + `?preset=high` (edit check.sh to accept optional query arg); Read PNGs: bloom/DOF visible on medium, none on low. Record draw calls, memory before/after 3 switches.
Commit `feat: post-processing, particles, presets`.
## Forbidden and avoid
V1–V6. Do not claim 60 fps from headless (V5, R1).
## Report back
Evidence: SHA, draw calls per preset, memory stable y/n. `ST add "Risks and follow-ups"` for perf hotspots found.
