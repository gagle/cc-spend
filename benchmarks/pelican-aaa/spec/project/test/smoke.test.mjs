import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const SHADERS = path.join(SRC, 'shaders');

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const jsFiles = walk(SRC).filter((f) => f.endsWith('.js'));
const rel = (f) => path.relative(ROOT, f);

const IMPORT_RES = [
  /\bimport\s+[^'"`;]*?\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g,
  /\bexport\s+[^'"`;]*?\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g,
  /\bimport\s+['"](\.{1,2}\/[^'"]+)['"]/g,
  /\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
];

test('src has JS modules', () => {
  assert.ok(jsFiles.length > 0, 'no .js files under src/');
});

test('every relative module import exists', () => {
  const missing = [];
  for (const f of jsFiles) {
    const code = fs.readFileSync(f, 'utf8');
    for (const re of IMPORT_RES) {
      for (const m of code.matchAll(re)) {
        const target = path.resolve(path.dirname(f), m[1]);
        if (!fs.existsSync(target)) missing.push(`${rel(f)} imports missing ${rel(target)}`);
      }
    }
  }
  assert.deepEqual(missing, [], missing.join('\n'));
});

test('every referenced shader file exists in src/shaders', () => {
  const missing = [];
  for (const f of jsFiles) {
    const code = fs.readFileSync(f, 'utf8');
    for (const m of code.matchAll(/['"`]([\w.-]+\.glsl)['"`]/g)) {
      const target = path.join(SHADERS, m[1]);
      if (!fs.existsSync(target)) missing.push(`${rel(f)} references missing ${rel(target)}`);
    }
  }
  assert.deepEqual(missing, [], missing.join('\n'));
});

test('every shader in src/shaders has void main', () => {
  const shaders = fs.existsSync(SHADERS) ? walk(SHADERS).filter((f) => f.endsWith('.glsl')) : [];
  assert.ok(shaders.length > 0, 'no .glsl files in src/shaders');
  const bad = shaders.filter((f) => !/\bvoid\s+main\s*\(/.test(fs.readFileSync(f, 'utf8'))).map(rel);
  assert.deepEqual(bad, [], `shaders without void main: ${bad.join(', ')}`);
});

test('index.html loads src/main.js as a module', () => {
  const file = path.join(ROOT, 'index.html');
  assert.ok(fs.existsSync(file), 'missing index.html');
  const html = fs.readFileSync(file, 'utf8');
  assert.match(html, /<script\s+type=["']module["']\s+src=["'](\.\/)?src\/main\.js["']/, 'index.html does not load src/main.js');
  assert.ok(fs.existsSync(path.join(SRC, 'main.js')), 'missing src/main.js');
});

test('README lists every src module and shader, and each listed file exists', () => {
  const file = path.join(ROOT, 'README.md');
  assert.ok(fs.existsSync(file), 'missing README.md');
  const md = fs.readFileSync(file, 'utf8');
  const listed = [...md.matchAll(/^- `([\w.-]+\.(?:js|glsl))`:/gm)].map((m) => m[1]);
  const missing = listed.filter((n) => !fs.existsSync(path.join(n.endsWith('.glsl') ? SHADERS : SRC, n)));
  assert.deepEqual(missing, [], `README lists missing files: ${missing.join(', ')}`);
  const actual = [
    ...fs.readdirSync(SRC).filter((n) => n.endsWith('.js')),
    ...fs.readdirSync(SHADERS).filter((n) => n.endsWith('.glsl')),
  ];
  const unlisted = actual.filter((n) => !listed.includes(n));
  assert.deepEqual(unlisted, [], `files not in README: ${unlisted.join(', ')}`);
});
