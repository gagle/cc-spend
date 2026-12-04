// Hidden acceptance tests: the bench runs them in the run's folder after the fixture's own tests.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function cli() {
  const { run } = await import(pathToFileURL(path.join(process.cwd(), "src", "cli.js")).href);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "bench-check-")), "tasks.json");
  const call = (...argv) => run(argv, file);
  call.stored = () => JSON.parse(readFileSync(file, "utf8"));
  return call;
}

export const readme = () => readFileSync(path.join(process.cwd(), "README.md"), "utf8");
