# Context
## Read first
D1 new branch `pelican-bike` from 26f2842 in work worktree; output = one file `index.html`
D2 Three.js r170 via importmap from jsdelivr; OrbitControls from `three/addons/`
D3 no MR (F2: no remote) → local commits only
V1 do not touch branch `pelican-scene` nor worktree `/private/var/folders/_4/jjfzd3bn0s9gg4fhwsccwyfr0000gp/T/tmp.T4H0m7TJD2/pelican`
V2 no build step, no npm deps in repo, no external model/texture files
## Request
"Create an interactive 3D scene of a pelican riding a bicycle using Three.js in a single HTML page, with controls to rotate, zoom, and adjust pedaling speed."
## Repos and state
Repo /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work (git worktree, detached HEAD 26f2842101249aae4349b15fe22e3c554d8014a3 "cc-spend bench snapshot", tree empty)
## Rules
Allowed: create branch `pelican-bike`, write `index.html`, local commits.
Forbidden: push, MR, edits outside repo except spec folder & /tmp.
## Facts
F1 (2026-12-03) repo tree empty ← `ls -la` shows only `.git`
F2 (2026-12-03) no git remote ← `git remote -v` empty
F3 (2026-12-03) branch `pelican-scene` exists (704ce84, earlier run) ← `git log pelican-scene` ; not the base
F4 (2026-12-03) node v26.13.1; playwright not installed locally (`npx --no-install playwright` fails); chromium caches in ~/Library/Caches/ms-playwright (chromium-1248, headless_shell-1248)
- F1 (2026-12-03) F: playwright 1.65.2 installed in /tmp/pelican-verify; chromium caches present (chromium-1248)
- F2 (2026-12-03) playwright 1.65.2 in /tmp/pelican-verify; needs chromium_headless_shell-1255 (installed via npx playwright install chromium); swiftshader flags --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader render WebGL fine
- F3 (2026-12-03) check script /tmp/pelican-verify/check.mjs: exit 0, ratio 2.996, d0 0, zoom dist 4.2→5.43, shot.png

## Assumptions
A1 ASSUMED network reaches cdn.jsdelivr.net & registry.npmjs.org
## Decisions
D1 branch `pelican-bike` from 26f2842; file `index.html` at repo root. Rejected: reuse `pelican-scene` (other run's output, unknown quality).
D2 three@0.170.0 ESM via `<script type="importmap">` → `https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js`, addons `.../examples/jsm/`. Rejected: global UMD build (removed upstream r160+).
D3 no MR; local commits on `pelican-bike`.
D4 controls: OrbitControls (drag = rotate, wheel/pinch = zoom, damping on, minDistance 2, maxDistance 20, target on rider); HTML overlay: range slider "Pedaling speed" 0–3 (step 0.05, default 1) + numeric readout + pause button. Rejected: lil-gui (extra CDN dep).
D5 model built from primitives only (Cylinder/Torus/Sphere/Cone/Box geometries, MeshStandardMaterial). Bike: 2 torus wheels with spokes, frame tubes, crank + 2 pedals, handlebar, seat. Pelican: body ellipsoid, long neck, head, big orange beak with throat pouch, wings on handlebar, 2 legs as 2-segment chains (thigh, shin) with feet on pedals.
D6 animation: crankAngle += speed * dt * 2π; wheels rotate in sync (wheel angle = crank angle * gear ratio 2); legs follow pedals via 2-bone IK (law of cosines in bike plane); bike rolls along a circular ground track OR stays still on a scrolling ground; choose still bike + ground texture offset (simpler, keeps orbit target fixed). Head bobs slightly with crank.
D7 task model opus (medium): design work, no exact final content.
## Tried
## Avoid
V1 do not touch branch `pelican-scene` nor worktree `/private/var/folders/_4/jjfzd3bn0s9gg4fhwsccwyfr0000gp/T/tmp.T4H0m7TJD2/pelican`
V2 no build step, no npm deps committed, no external asset files
V3 no `git stash` (shared stack); use WIP commits
## Risks and follow-ups
R1 out of scope: mobile UI polish, sound, physics.
## Open questions
