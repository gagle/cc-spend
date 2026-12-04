// Instanced grass blades on a tile that wraps around the player.
// Placement reads the terrain heightfield texture; wind and the bike bend the blades.
uniform sampler2D uHeightTex;
uniform vec2 uTerrainOrigin;
uniform float uTerrainSize;
uniform float uTexScale;
uniform float uTexelHalf;
uniform vec3 uCenter;
uniform float uTile;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
uniform vec3 uBikePos;

attribute vec4 aOffset; // xy: position in tile, z: rotation, w: random
attribute vec2 aShape;  // x: height, y: width

varying float vT;
varying float vRand;
varying vec3 vNormal;
varying vec3 vTerrainN;
varying vec3 vWorld;
varying float vDry;

#include <fog_pars_vertex>

vec4 terrainSample(vec2 wp) {
  vec2 uv = (wp - uTerrainOrigin) / uTerrainSize * uTexScale + uTexelHalf;
  return texture2D(uHeightTex, uv);
}

void main() {
  vec2 rel = mod(aOffset.xy - uCenter.xz + uTile * 0.5, uTile) - uTile * 0.5;
  vec2 wp = uCenter.xz + rel;
  vec4 tex = terrainSample(wp);

  float dist = length(rel);
  float fade = smoothstep(uTile * 0.5, uTile * 0.36, dist);
  float keep = step(aOffset.w, tex.y * 1.02 - 0.02);
  float height = aShape.x * fade * keep * (0.55 + 0.45 * tex.y);

  vT = position.y;
  vRand = aOffset.w;
  vTerrainN = normalize(vec3(tex.z, sqrt(max(1.0 - tex.z * tex.z - tex.w * tex.w, 0.0)), tex.w));

  if (height < 0.02) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // culled: outside the clip volume
    vNormal = vec3(0.0, 1.0, 0.0);
    vWorld = vec3(0.0);
    vDry = 0.0;
    return;
  }

  float r = aOffset.z;
  vec3 across = vec3(cos(r), 0.0, sin(r));
  vec3 facing = vec3(-sin(r), 0.0, cos(r));

  // Wind: large travelling gusts plus per-blade flutter.
  float gust = sin(dot(wp, uWindDir) * 0.11 - uTime * 1.3) * 0.5 + 0.5;
  gust *= sin(dot(wp, vec2(-uWindDir.y, uWindDir.x)) * 0.05 + uTime * 0.37) * 0.35 + 0.65;
  float flutter = sin(uTime * (2.5 + aOffset.w * 2.0) + aOffset.w * 40.0 + wp.x * 0.8) * 0.12;
  vec2 bendVec = uWindDir * (uWindStrength * (0.15 + gust * 0.85) + flutter);
  // Natural rest lean.
  bendVec += vec2(cos(aOffset.w * 31.0), sin(aOffset.w * 31.0)) * 0.18;

  // The bike pushes blades away.
  vec2 away = wp - uBikePos.xz;
  float bd = length(away);
  float push = smoothstep(1.3, 0.15, bd) * step(abs(uBikePos.y - tex.x), 2.5);
  bendVec += (away / max(bd, 0.001)) * push * 1.4;

  float bend = min(length(bendVec), 1.4);
  vec2 bdir = bendVec / max(length(bendVec), 1e-4);
  float t = position.y;
  float curve = t * t * bend;

  vec3 pos = vec3(wp.x, tex.x, wp.y);
  pos += across * position.x * aShape.y * (0.7 + 0.3 * fade);
  pos.y += t * height * (1.0 - 0.35 * curve * curve);
  pos.xz += bdir * curve * height * 0.75;

  // Normal: blade face tilted by the bend, rounded across the blade.
  vec3 n = normalize(facing + across * position.x * 1.5);
  n = normalize(n + vec3(bdir.x, 0.0, bdir.y) * curve * 0.5);
  vNormal = n;
  vWorld = pos;
  vDry = clamp(sin(wp.x * 0.031 + 1.3) * sin(wp.y * 0.027 - 0.4) * 1.6 + aOffset.w * 0.4 - 0.4, 0.0, 1.0);

  vec4 mvPosition = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
