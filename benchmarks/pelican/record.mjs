// Records 10 s of a pelican page: idle, drag to rotate, wheel to zoom, pedal speed to max.
// Usage (Playwright is not a cc-spend dependency; install it anywhere, run from there):
//   cd "$(mktemp -d)" && npm i playwright && node <repo>/benchmarks/pelican/record.mjs <page.html> <out-name>
// Writes <out-name>.mp4 and <out-name>.gif next to the page (needs Google Chrome and ffmpeg).
// Frames are screenshots: Playwright's own video adds a grey band in headless Chrome.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [page, name] = process.argv.slice(2);
if (!page || !name) throw new Error("usage: record.mjs <page.html> <out-name>");
const { chromium } = createRequire(path.join(process.cwd(), "x.js"))("playwright");
const dir = mkdtempSync(path.join(tmpdir(), "pelican-"));
const size = { width: 960, height: 540 };
const browser = await chromium.launch({ channel: "chrome" });
const tab = await (await browser.newContext({ viewport: size })).newPage();
await tab.goto(pathToFileURL(path.resolve(page)).href, { waitUntil: "networkidle" });
await tab.waitForTimeout(1000);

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
const slider = await tab.evaluate(() => {
  const range = document.querySelector('input[type="range"]');
  if (!range) return false;
  range.value = range.max || "10";
  range.dispatchEvent(new Event("input", { bubbles: true }));
  range.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
});
await capture;
await browser.close();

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
