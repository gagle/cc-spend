# T08 README and final verification
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
`README.md` + full requirement audit against context.md Request; fix small gaps; final commit.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle`. Request = context.md `## Request` (read it). README prose in ASD-STE100 Simplified Technical English (Rules). Modules D3, presets D6. No remote (F2, R2) → no push.
## Instructions
1. README.md: title, run (`python3 -m http.server` → `http://localhost:8000`), controls (W/S, A/D, C, mouse rotate, wheel zoom, sliders, quality, mute), presets table (D6), architecture: one line per module in `src/` + one line per shader in `src/shaders/`, test (`node --test`), perf note (R1).
2. Audit: make `notes/T08-audit.md` in spec folder: each Request bullet → file:symbol evidence or GAP. Check spokes ≥ 32 each, grass ≥ 50000 every preset, sky sun+moon+stars, rim shader, IK, steering handlebar, chain motion, dust, leaves, LOD, SSAO/DOF/bloom/AA, fog, tone mapping, audio wind + chain, mute, FPS HUD.
3. Fix GAPs that fit ≤ ~15k tokens; larger GAP → new task (`ST task`), status of T08 still DONE if README + audit done.
4. Smoke test must also cover: every `src/*.js` module listed in README (add test).
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` all pass; `bash tools/check.sh /tmp/pelican-T08.png` → `check ok`; audit file has 0 GAP or each GAP → task id; `git status` clean after commit `docs: README, final audit`.
## Forbidden and avoid
V1–V6. No push (R2). No claims of 60 fps measured (R1): README says target + how to check (HUD FPS).
## Report back
Evidence: SHA, test count, GAP count. Final state: branch + SHA for user review.
