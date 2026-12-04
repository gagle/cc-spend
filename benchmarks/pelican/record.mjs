// Records 10 s of a pelican page: idle, drag to rotate, wheel to zoom, pedal speed to max (W held: ride).
// Usage (Playwright is not a cc-spend dependency; install it anywhere, run from there):
//   cd "$(mktemp -d)" && npm i playwright && node <repo>/benchmarks/pelican/record.mjs <page.html> <out-name>
// Writes <out-name>.mp4 and <out-name>.gif next to the page (needs Google Chrome and ffmpeg).
// Frames are screenshots: Playwright's own video adds a grey band in headless Chrome.
// The page is served over http from its folder: ES modules and fetched shaders do not load from file://.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const [page, name] = process.argv.slice(2);
if (!page || !name) throw new Error("usage: record.mjs <page.html> <out-name>");
const { chromium } = createRequire(path.join(process.cwd(), "x.js"))("playwright");
const dir = mkdtempSync(path.join(tmpdir(), "pelican-"));
const size = { width: 960, height: 540 };
const browser = await chromium.launch({ channel: "chrome" });
const tab = await (await browser.newContext({ viewport: size })).newPage();
const root = path.dirname(path.resolve(page));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
};
const server = createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  let body;
  try {
    body = readFileSync(file.startsWith(root) ? file : "");
  } catch {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": types[path.extname(file)] ?? "text/plain" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/${path.basename(page)}`;
await tab.goto(url, { waitUntil: "networkidle" });
await tab.waitForTimeout(3000);

const start = Date.now();
let frames = 0;
const capture = (async () => {
  while (Date.now() - start < 10_000) {
    frames++;
    const file = path.join(dir, `f${String(frames).padStart(4, "0")}.jpg`);
    writeFileSync(file, await tab.screenshot({ type: "jpeg", quality: 80 }));
  }
})();
const at = (second) => tab.waitForTimeout(Math.max(0, start + second * 1000 - Date.now()));
const cx = size.width / 2;
const cy = size.height / 2;
await at(2.5);
await tab.mouse.move(cx, cy);
await tab.mouse.down();
await tab.mouse.move(cx + 260, cy - 40, { steps: 40 }); // rotate
await tab.mouse.up();
await at(5);
for (let i = 0; i < 8; i++) {
  await tab.mouse.wheel(0, -120); // zoom in
  await tab.waitForTimeout(120);
}
await at(7);
await tab.keyboard.down("w"); // games: ride forward for the rest of the clip
const slider = await tab.evaluate(() => {
  const ranges = [...document.querySelectorAll('input[type="range"]')];
  const label = (r) =>
    `${r.id} ${r.name} ${r.closest("label")?.textContent ?? ""} ${r.previousElementSibling?.textContent ?? ""}`;
  const range = ranges.find((r) => /pedal|speed|cadence/i.test(label(r))) ?? ranges[0];
  if (!range) return false;
  range.value = range.max || "10";
  range.dispatchEvent(new Event("input", { bubbles: true }));
  range.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
});
await capture;
await browser.close();
server.close();

const out = path.join(path.dirname(page), name);
const input = [
  "-y",
  "-loglevel",
  "error",
  "-framerate",
  String(frames / 10),
  "-i",
  path.join(dir, "f%04d.jpg"),
];
execFileSync("ffmpeg", [
  ...input,
  "-r",
  "24",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-crf",
  "30",
  `${out}.mp4`,
]);
execFileSync("ffmpeg", [
  ...input,
  "-vf",
  "fps=8,scale=400:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse",
  `${out}.gif`,
]);
console.log(
  `${out}.mp4 ${out}.gif · ${String(frames)} frames · speed slider ${slider ? "found" : "not found"}`,
);
