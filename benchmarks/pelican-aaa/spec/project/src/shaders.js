const cache = new Map();
const loaded = new Map();

export function loadShader(file) {
  if (!cache.has(file)) {
    const url = new URL('./shaders/' + file, import.meta.url);
    cache.set(file, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Shader ${file}: HTTP ${r.status}`);
      return r.text();
    }).then((text) => { loaded.set(file, text); return text; }));
  }
  return cache.get(file);
}

export async function preloadShaders(files) {
  const texts = await Promise.all(files.map(loadShader));
  return Object.fromEntries(files.map((f, i) => [f, texts[i]]));
}

/** Synchronous access to a shader that preloadShaders() already fetched. */
export function getShader(file) {
  const text = loaded.get(file);
  if (text === undefined) throw new Error(`Shader ${file} not preloaded`);
  return text;
}
