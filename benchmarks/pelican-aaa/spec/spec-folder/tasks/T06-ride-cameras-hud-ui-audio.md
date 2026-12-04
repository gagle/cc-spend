# T06 Ride, cameras, HUD, UI, audio
Spec: /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game/main.md (follow its protocol)
## Goal
Playable loop: bike + pelican ride the road, keyboard + chase/orbit camera, HUD (speed, distance, FPS), UI panel (speed slider, time slider, quality select, mute), procedural WebAudio.
## Context
REPO=/Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work, branch `feat/pelican-bicycle`. APIs D3 `controls.js`, `hud.js`, `audio.js`, `main.js`; quality D6 (`setQuality`, `onQualityChange`). Riding D8, audio D11. World/road API from T02/T03.
## Instructions
1. main.js: state `{s, offset, speed, targetSpeed, steer, distance, hours}`; speed eases to targetSpeed; s += speed·dt mod road length; pose bike at `road.sample(s)` + normal·offset, y = heightAt, yaw from tangent, lean from steer; distance += speed·dt.
2. controls.js: keys W/S (targetSpeed ±, 0..12 m/s), A/D steer (eased, returns to 0), C toggles chase ↔ orbit. Chase: spring-damped camera behind/above bike, looks ahead. Orbit: OrbitControls (`three/addons/controls/OrbitControls.js`) target = bike, enabled only in orbit mode; wheel zoom, min/max distance. Ignore keys when focus in input.
3. hud.js: top-left speed (km/h), distance (m/km), FPS (1 s avg); bottom/right panel: range speed 0–12, range time 0–24 (step 0.1) + label, select low/medium/high, mute button; key hint line `W/S speed · A/D steer · C camera`. Styled glass panel in `src/style.css`.
4. Quality change → `onQualityChange`: update shadow map size (dispose map), pixel ratio, rebuild grass with new count (world API add `setQuality` if needed, note as Amended in context.md).
5. audio.js: AudioContext on first gesture; wind = white noise → bandpass (freq/gain ∝ speed, slow LFO gusts); chain = short filtered noise ticks scheduled at cadence (crank rev/s × 2 + freewheel tick when speed>0 & targetSpeed<speed); master gain + mute.
6. Time slider → sky.update(hours); default 16.5 (golden hour).
## Done evidence
`CC; cd /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work && node --test` pass; `bash tools/check.sh /tmp/pelican-T06.png` → `check ok`; Read PNG: chase view, HUD numbers, panel. Distance > 0 in screenshot (virtual time advanced).
Commit `feat: ride, cameras, HUD, UI, audio`.
## Forbidden and avoid
V1–V5. No audio files (V4). No AudioContext before gesture.
## Report back
Evidence: SHA, screenshot HUD values. `ST add Facts` for any world API added.
