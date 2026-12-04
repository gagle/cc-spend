import assert from "node:assert/strict";

import { cli, readme } from "./lib.mjs";

const run = await cli();
run("add", "No", "date");
run("add", "Old", "--due", "2000-01-01");
run("add", "Far", "--due", "2999-12-31");
run("add", "Same", "old", "--due", "2000-01-01");
assert.deepEqual(run("add", "x", "--due", "2026-02-30"), {
  code: 1,
  out: "invalid date: 2026-02-30",
});
assert.equal(run("add", "x", "--due", "tomorrow").out, "invalid date: tomorrow");
assert.equal(run.stored().length, 4);
assert.equal(
  run("list").out,
  [
    "[ ] 2 Old (due 2000-01-01)",
    "[ ] 4 Same old (due 2000-01-01)",
    "[ ] 3 Far (due 2999-12-31)",
    "[ ] 1 No date",
  ].join("\n"),
);
run("done", "4");
assert.equal(run("list", "--overdue").out, "[ ] 2 Old (due 2000-01-01)");
const doc = readme();
assert.ok(
  doc.includes("--due") && doc.includes("--overdue"),
  "README documents --due and --overdue",
);
console.log("c3 ok");
