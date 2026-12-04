import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { run } from "../src/cli.js";

test("add, done, list", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "tasks-")), "tasks.json");
  assert.deepEqual(run(["add", "Pay", "rent"], file), { code: 0, out: "added 1" });
  run(["add", "Call", "mum"], file);
  assert.deepEqual(run(["done", "1"], file), { code: 0, out: "done 1" });
  assert.equal(run(["list"], file).out, "[ ] 2 Call mum");
  assert.equal(run(["list", "--all"], file).out, "[x] 1 Pay rent\n[ ] 2 Call mum");
  assert.equal(run(["nope"], file).code, 1);
});
