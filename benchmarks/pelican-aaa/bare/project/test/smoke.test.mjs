// Smoke test: run with `node --test` (no install needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'src');
const shaderDir = join(srcDir, 'shaders');
const html = readFileSync(join(root, 'index.html'), 'utf8');

function walk(dir, ext) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, ext));
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function importSpecifiers(code) {
  const specs = new Set();
  const patterns = [
    /\bimport\s+[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bexport\s+[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of code.matchAll(re)) specs.add(m[1]);
  return [...specs];
}

const importMap = (() => {
  const m = html.match(/<script\s+type="importmap"\s*>([\s\S]*?)<\/script>/);
  assert.ok(m, 'index.html must contain an import map');
  return JSON.parse(m[1]).imports;
})();

test('index.html loads src/main.js as an ES module', () => {
  assert.match(html, /<script[^>]*type="module"[^>]*src="(\.\/)?src\/main\.js"/);
  assert.ok(existsSync(join(srcDir, 'main.js')), 'src/main.js exists');
});

test('import map provides three and its addons from a CDN', () => {
  assert.match(importMap.three, /^https:\/\//);
  assert.match(importMap['three/addons/'], /^https:\/\/.*\/$/);
});

test('every module imported by the code exists (whole import graph from main.js)', () => {
  const seen = new Set();
  const queue = [join(srcDir, 'main.js')];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const spec of importSpecifiers(code)) {
      if (spec.startsWith('.') || spec.startsWith('/')) {
        const target = resolve(dirname(file), spec);
        assert.ok(existsSync(target), `${relative(root, file)} imports missing module ${spec}`);
        queue.push(target);
      } else {
        const mapped = spec in importMap || Object.keys(importMap).some((k) => k.endsWith('/') && spec.startsWith(k));
        assert.ok(mapped, `${relative(root, file)} imports bare specifier "${spec}" that the import map does not provide`);
      }
    }
  }
  // Every module under src/ is reachable, and their imports also resolve.
  for (const file of walk(srcDir, '.js')) {
    assert.ok(seen.has(file), `${relative(root, file)} is not reachable from src/main.js`);
  }
});

test('every shader file the code references exists in src/shaders', () => {
  const referenced = new Set();
  for (const file of walk(srcDir, '.js')) {
    const code = readFileSync(file, 'utf8');
    for (const m of code.matchAll(/['"`]([\w./-]+\.glsl)['"`]/g)) {
      const name = m[1].replace(/^\.?\/?(shaders\/)?/, '');
      referenced.add(name);
      assert.ok(existsSync(join(shaderDir, name)), `${relative(root, file)} references missing shader ${m[1]}`);
    }
  }
  assert.ok(referenced.size >= 10, 'code references the shader files');
  for (const file of walk(shaderDir, '.glsl')) {
    const name = relative(shaderDir, file);
    assert.ok(referenced.has(name), `shader ${name} is not used by any module`);
  }
});

test('every shader has a void main', () => {
  const shaders = walk(shaderDir, '.glsl');
  assert.ok(shaders.length > 0, 'shader directory is not empty');
  for (const file of shaders) {
    const code = stripComments(readFileSync(file, 'utf8'));
    assert.match(code, /\bvoid\s+main\s*\(\s*(void)?\s*\)/, `${relative(root, file)} has no void main()`);
  }
});

test('stylesheet linked by index.html exists', () => {
  for (const m of html.matchAll(/<link[^>]+href="([^"]+)"/g)) {
    if (/^https?:/.test(m[1])) continue;
    assert.ok(existsSync(join(root, m[1])), `missing ${m[1]}`);
  }
});
