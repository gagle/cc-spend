# T01 build index.html scene
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/scratch/2026-12-03-pelican-bicycle-threejs-scene/main.md (follow its protocol)
## Goal
Write /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work/index.html: Three.js pelican riding bicycle, orbit rotate/zoom, pedaling speed slider. Commit on branch `pelican-bike`.
## Context
- Repo /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work, detached HEAD 26f2842, tree empty (F1), no remote (F2).
- D1 branch `pelican-bike` from 26f2842; single file `index.html` at repo root.
- D2 importmap: `"three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js"`, `"three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"`; `import { OrbitControls } from 'three/addons/controls/OrbitControls.js'`.
- D4 OrbitControls: enableDamping, minDistance 2, maxDistance 20, target = rider center. Overlay: `<input type="range" id="speed" min="0" max="3" step="0.05" value="1">` labelled "Pedaling speed", readout `#speedVal`, button `#pause`. Help text: "Drag to rotate · Scroll to zoom".
- D5 primitives only. Bike: 2 wheels (Torus tire + spokes), frame tubes, crank arm pair + pedals, handlebar, seat. Pelican: white/grey body ellipsoid, S-neck, head, orange long beak + pouch, wings forward to handlebar, 2 legs (thigh+shin) + webbed orange feet on pedals.
- D6 loop: `crank += speed*dt*2π`; wheels rotate `crank*2`; legs via 2-bone IK (law of cosines) from hip to pedal; bike stays still, ground texture/stripes scroll with wheel speed; head bob with crank. Use `THREE.Clock`; handle window resize; shadows on; hemisphere + directional light; sky-colour background.
## Instructions
1. `cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work && git switch -c pelican-bike 26f2842`
2. Write `index.html` (one file; inline CSS + `<script type="module">`). Group objects: `bike`, `crankGroup`, `frontWheel`, `rearWheel`, `pelican`, legs `legL`/`legR`.
3. Expose `window.__scene = { scene, camera, controls, state }` where `state.speed`, `state.crank` (used by T02 checks).
4. Slider `input` → `state.speed`; pause toggles speed 0 ↔ last value; readout shows `x.xx×`.
5. Static check: `node -e "const h=require('fs').readFileSync('index.html','utf8');for(const k of ['importmap','OrbitControls','id=\"speed\"','__scene'])if(!h.includes(k))throw k;console.log('ok')"`
6. `git add index.html && git commit -m "feat: pelican riding bicycle three.js scene"` (end message with the commit attribution line).
## Done evidence
Step 5 prints `ok`; `git log --oneline -1 pelican-bike` shows the commit SHA.
## Forbidden and avoid
V1 no touch `pelican-scene` branch / other worktree. V2 no build, no npm deps, no asset files. V3 no `git stash`. No push.
## Report back
Evidence: commit SHA + "static check ok". `ST add Facts` for any CDN/version change.
