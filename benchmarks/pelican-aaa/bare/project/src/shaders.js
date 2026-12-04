// Loads every GLSL file under src/shaders/ once at startup and serves the sources by name.

export const SHADER_FILES = [
  'fullscreen.vert.glsl',
  'ssao.frag.glsl',
  'ao_composite.frag.glsl',
  'dof.frag.glsl',
  'sky.vert.glsl',
  'sky.frag.glsl',
  'water.vert.glsl',
  'water.frag.glsl',
  'grass.vert.glsl',
  'grass.frag.glsl',
  'rim.vert.glsl',
  'rim.frag.glsl',
  'dust.vert.glsl',
  'dust.frag.glsl',
];

const sources = new Map();

export async function loadShaders(onProgress) {
  let done = 0;
  await Promise.all(
    SHADER_FILES.map(async (name) => {
      const url = new URL(`./shaders/${name}`, import.meta.url);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Shader ${name} failed to load (${res.status})`);
      sources.set(name, await res.text());
      done++;
      if (onProgress) onProgress(done / SHADER_FILES.length);
    }),
  );
}

export function shader(name) {
  const src = sources.get(name);
  if (src === undefined) throw new Error(`Shader ${name} is not loaded`);
  return src;
}
