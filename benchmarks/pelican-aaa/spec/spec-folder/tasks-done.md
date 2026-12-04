# Closed tasks

| Id | Task | Model | Needs | Status | Evidence | File |
|---|---|---|---|---|---|---|
| T01 | Scaffold, renderer, quality, smoke test | opus | - | DONE | commit e44fd8e; node --test 5/5 pass; check.sh check ok; PNG lit cubes + shadows on plane; negative: missing shader → test fail + check fail | tasks/T01-scaffold-renderer-quality-smoke-test.md |
| T02 | Terrain, road, sky day-night | opus | T01 | DONE | 34ace42; node --test 5/5 pass; check.sh check ok (day /tmp/pelican-T02.png: hills, road, sky; 22h: stars + moon, restored HOURS 10) | tasks/T02-terrain-road-sky-day-night.md |
| T03 | Water, grass, trees LOD | opus | T02 | DONE | 7d5c6a1; node --test 5/5 pass; check ok; grass instances 80000; medium calls 288 triangles 925631; PNG shows lake reflection, grass, LOD trees | tasks/T03-water-grass-trees-lod.md |
| T04 | Procedural bicycle | opus | T01 | DONE | d35aa7c; node --test 5/5 pass; check.sh check ok; PNG side view: frame, 2 wheels 32 spokes each, crank, chain; bike 31532 tris | tasks/T04-procedural-bicycle.md |
| T05 | Pelican with IK and rim light | opus | T04 | DONE | 70f1d80; node --test 5/5 pass; check ok; IK max deviation 0.000 cm; pelican tris 115958 (frame 1044440); 2nd shot +0.5 s crank 0.566→1.131 rad, shin/pedal moved | tasks/T05-pelican-with-ik-and-rim-light.md |
| T06 | Ride, cameras, HUD, UI, audio | opus | T03,T05 | DONE | 8057721; node --test 5/5 pass; check ok /tmp/pelican-T06.png: chase view, HUD 21.6 km/h, 1.2 m, panel 22 km/h 16:30 medium | tasks/T06-ride-cameras-hud-ui-audio.md |
| T07 | Post-processing, particles, presets | opus | T06 | DONE | 489b94e; node --test 5/5; check ok default/?preset=low/?preset=high; calls low 292, medium 288 base / 558 post, high 558; memory stable (geo 155→155) | tasks/T07-post-processing-particles-presets.md |
| T08 | README and final verification | opus | T07 | DONE | e9867ce docs: README, final audit; node --test 6/6 pass; check.sh check ok; audit 0 GAP (notes/T08-audit.md); git clean | tasks/T08-readme-and-final-verification.md |
