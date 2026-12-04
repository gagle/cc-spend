const KEY = 'pelican.quality';
const dpr = () => (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);

// Single source of quality presets (D6). Grass >= 50000 on every preset.
export const PRESETS = {
  low:    { shadowMapSize: 1024, grassCount: 50000,  treeCount: 120, post: false, pixelRatio: 1,                         waterRT: 0.25 },
  medium: { shadowMapSize: 2048, grassCount: 80000,  treeCount: 220, post: true,  get pixelRatio() { return Math.min(dpr(), 1.5); }, waterRT: 0.5 },
  high:   { shadowMapSize: 4096, grassCount: 150000, treeCount: 350, post: true,  get pixelRatio() { return Math.min(dpr(), 2); },   waterRT: 1 },
};

const listeners = new Set();

function readName() {
  // `?preset=low|medium|high` URL override (checks); not persisted.
  try {
    const u = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('preset') : null;
    if (u && PRESETS[u]) return u;
  } catch { /* no location */ }
  try {
    const v = localStorage.getItem(KEY);
    if (v && PRESETS[v]) return v;
  } catch { /* storage unavailable */ }
  return 'medium';
}

let current = readName();

export function getQuality() {
  const p = PRESETS[current];
  return { name: current, shadowMapSize: p.shadowMapSize, grassCount: p.grassCount, treeCount: p.treeCount, post: p.post, pixelRatio: p.pixelRatio, waterRT: p.waterRT };
}

export function setQuality(name) {
  if (!PRESETS[name] || name === current) return getQuality();
  current = name;
  try { localStorage.setItem(KEY, name); } catch { /* ignore */ }
  const q = getQuality();
  for (const cb of listeners) cb(q);
  return q;
}

export function onQualityChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
