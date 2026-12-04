# T01 Scaffold, renderer, quality, smoke test
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
Runnable skeleton: index.html + import map, main loop, renderer, quality presets, shader loader, smoke test, check script.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, detached at 2e015eb, empty (F1), no remote (F2). Branch D1 `feat/pelican-bicycle`.
Import map D2. APIs D3 (`main.js`, `renderer.js`, `quality.js`, `shaders.js`). Presets D6. Smoke test rules D12, file `test/smoke.test.mjs` (F7).
Chrome path F4. Headless FPS not trusted (A1, V5).
## Instructions
1. `cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && git switch -c feat/pelican-bicycle`
2. `index.html`: full-screen canvas `#scene`, empty `<div id="hud">`, `<div id="ui">`, import map D2, `<script type="module" src="./src/main.js">`. Base CSS in `src/style.css`.
3. `src/renderer.js`, `src/quality.js`, `src/shaders.js` per D3/D6.
4. `src/main.js`: renderer, scene, PerspectiveCamera(55), temp ground plane + test cube with MeshStandardMaterial, DirectionalLight with shadows (size from preset), rAF loop with `THREE.Timer` or Clock. Expose `window.__pelican = {renderer, scene, camera}` for checks.
5. `src/shaders/debug.vert.glsl` + `debug.frag.glsl` (simple full shaders, used by test cube ShaderMaterial via `loadShader`) → proves the loader; later tasks may delete them.
6. `test/smoke.test.mjs` (node:test, node:fs, node:path only) per D12; recursive scan of `src/`; one `test()` per rule; fail message names the missing file.
7. `tools/check.sh <png>`: start `python3 -m http.server 8765` in REPO (background, kill on exit), run Chrome headless: `--headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --enable-logging=stderr --v=0 --virtual-time-budget=10000 --window-size=1280,720 --screenshot=<png> http://localhost:8765/`; save stderr to `/tmp/pelican-console.log`; exit 1 if it holds `Uncaught` or `CONSOLE` lines with `error` (case-insensitive) from localhost/cdn origin. Print `check ok` else.
8. Verify, then commit explicit paths (V2): `git add index.html src test tools && git commit -m "feat: scaffold renderer, quality, smoke test"`.
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` → all pass; `bash tools/check.sh /tmp/pelican-T01.png` → `check ok`; Read the PNG → lit cube on plane visible.
Negative test: rename a shader temp → `node --test` fails; restore.
## Forbidden and avoid
V1 V2 V3. No package.json. Do not trust headless FPS (V5).
## Report back
Evidence: commit SHA, test count passed, check ok. `ST add Facts` if Chrome flags differ from step 7 (exact working flags).
