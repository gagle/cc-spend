# T04 Procedural bicycle
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
`src/bicycle.js`: detailed procedural bicycle with speed-synced wheels, crank, chain; steerable handlebar; API per D3.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle`. API D3 `createBicycle()` → `{group, update(dt,{speed, steer}), getPedalWorld('L'|'R'), seat, gripL, gripR, crankAngle, wheelRadius:0.34}`. Drivetrain D9. Units metres, +Z forward, Y up, ground contact at y=0 of group.
## Instructions
1. Frame: TubeGeometry along straight/curved paths (top tube, down tube, seat tube, chain stays, seat stays, fork with bend, head tube), MeshPhysicalMaterial clearcoat paint; metal parts metalness 1 roughness 0.3.
2. Wheels: rim (torus), tyre (torus, dark rubber, rough), hub, ≥ 32 spokes each (tangent-laced: InstancedMesh of thin cylinders or merged geometry), valve. Front wheel in steering group with fork + handlebar + stem; handlebar drops/grips; `gripL/gripR` Object3D markers.
3. Crankset: chainring (gear teeth via extruded Shape), 2 crank arms, pedals with spindle (pedals stay level: counter-rotate), rear cassette. Chain: closed path around chainring + cog; links as InstancedMesh (~100) moved along path by offset = crank angle · chainring radius.
4. Saddle (lathe/extrude shape) + seat post; `seat` Object3D at saddle top.
5. update: wheel spin = ∫ speed/0.34; crank = wheel/2.6; steer → steering group yaw (≤ 0.5 rad) about head-tube axis; castShadow on all.
6. Temp: main.js shows bike on ground plane/world, speed 5 m/s, steer sin(t) to verify.
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` pass; `bash tools/check.sh /tmp/pelican-T04.png` → `check ok`; Read PNG (camera close, side view): frame, 2 wheels with visible spokes, crank, chain. Node check: grep source for spoke count const ≥ 32.
Commit `feat: procedural bicycle`.
## Forbidden and avoid
V1–V4. No model files. Do not change other modules' APIs (D3).
## Report back
Evidence: SHA, spoke count, triangles of bike. `ST add Facts`: seat height, pedal circle centre (bike-local), grip positions → T05 needs them.
