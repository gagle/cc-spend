# T03 Water, grass, trees LOD
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
Lake water shader (reflection + waves), ≥ 50,000 instanced wind grass blades (custom shader), trees with 3-level LOD; added in `world.js`.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle`. APIs D3: `water.js`, `grass.js`, `trees.js`, `world.js`. Shaders D4: `water.vert.glsl`, `water.frag.glsl`, `grass.vert.glsl`, `grass.frag.glsl`. Presets D6 (grassCount, treeCount, waterRT). Lake facts from T02 (`ST show F`). Road API `distanceTo(x,z)`.
## Instructions
1. `water.js`: circle/plane at y=0 over lake basin; planar reflection: mirror camera about y=0 → WebGLRenderTarget (size = viewport·waterRT), hide water mesh during pass; ShaderMaterial: vertex sum of 3–4 Gerstner/sine waves, fragment normal from analytic derivatives + scrolling noise, fresnel mix reflection (projected UV distorted by normal) with deep colour, sun specular from `uSunDir`, fog includes.
2. `grass.js`: one blade geometry (5–7 verts tapered, 2 segments+), InstancedMesh or InstancedBufferGeometry with per-instance offset/scale/rotation/phase attributes; scatter in ring around camera-independent area (e.g. 220×220 m around road) using `heightAt`, skip road (`distanceTo` < width/2+0.5) and lake (y<0.2). Vertex: wind bend ∝ height², noise gusts from `uTime`, `uWindDir`. Fragment: base→tip gradient, simple sun lambert + translucency, fog. `frustumCulled=false` or correct bounding sphere.
3. `trees.js`: N trees off-road/off-lake; `THREE.LOD` levels: 0 (≤ 30 m) trunk cylinder + branches + 4–6 icosahedron leaf clumps displaced; 1 (≤ 80 m) trunk + 2 clumps; 2 = low cone/billboard. Share geometries/materials; castShadow on level 0–1. Export leaf-clump world positions list for T07 leaves.
4. world.update passes time, wind, camera to grass/water.
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` pass; `bash tools/check.sh /tmp/pelican-T03.png` → `check ok`; Read PNG: grass, trees, lake reflection. Log in console `grass instances <n>` → n ≥ 50000 (grep `/tmp/pelican-console.log`). Record `renderer.info.render.calls` + triangles at medium.
Commit `feat: water, grass, trees`.
## Forbidden and avoid
V1–V6. Grass < 50000 on any preset (D6) forbidden. No per-blade Mesh objects.
## Report back
Evidence: SHA, grass count, draw calls, triangles. `ST add Facts`: leaf-clump export name for T07.
