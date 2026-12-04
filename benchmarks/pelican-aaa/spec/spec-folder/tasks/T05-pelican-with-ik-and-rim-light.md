# T05 Pelican with IK and rim light
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
`src/pelican.js`: high-poly procedural pelican seated on the bike, legs pedal by 2-bone IK, head bob, wing balance in turns, fresnel rim overlay.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle`. API D3 `createPelican(bike)` → `{group, update(dt,{speed, steer, time})}`. Bike API D3; bike geometry facts from T04 (`ST show F` → seat height, pedal centre, grips). Rim D5, shaders `rim.vert.glsl`/`rim.frag.glsl` (uniforms `uRimColor`, `uRimPower`, `uIntensity`).
## Instructions
1. Body: LatheGeometry / deformed high-seg SphereGeometry (≥ 64×48) sculpted by vertex displacement (breast, back, tail taper); white/grey MeshPhysicalMaterial with sheen.
2. Neck: TubeGeometry along S-curve with bone-like segments; head sphere sculpted; long beak = 2 tapered extrusions (upper hook tip orange-yellow); throat pouch = skinned/sagging membrane (custom geometry below lower beak, subsurface-like colour, slight jiggle in update).
3. Eyes: sclera + iris + specular (MeshPhysical clearcoat).
4. Wings: arm bones as Groups (shoulder, elbow, wrist); feathers = InstancedMesh (≥ 200 per wing, primaries/secondaries/coverts layered) on curved feather geometry; wing grips handlebar (wrist toward gripL/gripR) and roll/opens on steer for balance.
5. Legs: thigh/shin bones, orange webbed feet; 2-bone analytic IK (law of cosines, knee pole forward) from hip to `bike.getPedalWorld` each frame; feet orient to pedal.
6. Head bob: sin of crank angle ×2, plus speed-scaled pitch. Body leans into steer.
7. Rim overlay meshes per D5 on body, head, neck; fresnel = pow(1-dot(N,V), uRimPower).
8. main.js temp: pelican on bike, bike animating.
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` pass; `bash tools/check.sh /tmp/pelican-T05.png` → `check ok`; Read PNG close-up: pelican on saddle, beak + pouch, feet on pedals. 2nd screenshot after +0.5 s virtual time (`--virtual-time-budget=10500`): feet moved with pedals.
Commit `feat: pelican with IK and rim light`.
## Forbidden and avoid
V1–V6. No skinned GLTF. Feet must touch pedals (IK error ≤ 2 cm): log max IK error once in console.
## Report back
Evidence: SHA, IK max error, triangle count. `ST add Facts` on any bike API change needed (fix forward, keep D3 names).
