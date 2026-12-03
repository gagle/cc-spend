// Tasks on disk: one JSON array.

import { existsSync, readFileSync, writeFileSync } from "node:fs";

export function load(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
}

export function save(file, tasks) {
  writeFileSync(file, `${JSON.stringify(tasks, null, 2)}\n`);
}
