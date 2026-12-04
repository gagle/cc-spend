# T02 headless verify and fix
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/scratch/2026-12-03-pelican-bicycle-threejs-scene/main.md (follow its protocol)
## Goal
Load /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work/index.html in headless Chromium; prove no errors, render, slider + orbit work; fix bugs; commit fixes on `pelican-bike`.
## Context
- T01 commit on branch `pelican-bike`; page exposes `window.__scene = { scene, camera, controls, state }` (`state.speed`, `state.crank`).
- F4 playwright not in repo; chromium caches exist in ~/Library/Caches/ms-playwright. A1 ASSUMED network to CDN & npm.
- V2: install playwright only in /tmp, never in repo.
## Instructions
1. `mkdir -p /tmp/pelican-verify && cd /tmp/pelican-verify && npm init -y >/dev/null && npm i playwright@latest` (if browser missing: `npx playwright install chromium`).
2. Serve: `cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work && python3 -m http.server 8765` (run_in_background).
3. Write /tmp/pelican-verify/check.mjs: open `http://localhost:8765/index.html`, collect `pageerror` + console errors, wait 2s, assert `__scene.state.crank > 0`; set slider to 3 via `page.fill('#speed','3')` + dispatch input, assert `state.speed===3`; record crank delta over 1s at speed 1 vs 3 (ratio ≈ 3 ±30%); set 0 → crank delta < 0.01; simulate mouse drag on canvas → camera.position changes; `page.mouse.wheel(0,500)` → camera distance to target grows; screenshot `/tmp/pelican-verify/shot.png`. Print JSON results; exit 1 on any failure.
4. `node /tmp/pelican-verify/check.mjs`. Read shot.png: pelican visible on bike, feet on pedals, beak visible. Fix `index.html` for any failure or visual defect, re-run.
5. Commit fixes: `git -C /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican/work commit -am "fix: <what>"` (attribution line). No fixes → no commit.
6. Stop the server.
## Done evidence
check.mjs exits 0 with all asserts true; screenshot inspected; `git log --oneline -1 pelican-bike` SHA.
## Forbidden and avoid
V1, V2 (no node_modules/package.json in repo), V3 no `git stash`. No push.
## Report back
Evidence: final SHA + "check.mjs 0 errors, speed ratio <r>". `ST add Facts` for playwright version used.
