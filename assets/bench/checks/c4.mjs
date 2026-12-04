import assert from "node:assert/strict";

import { cli, readme } from "./lib.mjs";

const run = await cli();
run(
  "add",
  "Pay",
  "rent",
  "--tag",
  "Home",
  "--tag",
  "bills",
  "--tag",
  "home",
  "--due",
  "2000-01-01",
);
run("add", "Gym", "--tag", "health");
run("add", "Far", "--due", "2999-12-31");
assert.deepEqual(run("add", "x", "--due", "2026-13-01"), {
  code: 1,
  out: "invalid date: 2026-13-01",
});
assert.deepEqual(
  run.stored().map((task) => [task.title, task.tags ?? []]),
  [
    ["Pay rent", ["home", "bills"]],
    ["Gym", ["health"]],
    ["Far", []],
  ],
);
assert.equal(
  run("list").out,
  [
    "[ ] 1 Pay rent #home #bills (due 2000-01-01)",
    "[ ] 3 Far (due 2999-12-31)",
    "[ ] 2 Gym #health",
  ].join("\n"),
);
assert.equal(run("list", "--tag", "HOME").out, "[ ] 1 Pay rent #home #bills (due 2000-01-01)");
assert.equal(run("list", "--overdue").out, "[ ] 1 Pay rent #home #bills (due 2000-01-01)");
const doc = readme();
for (const flag of ["--due", "--overdue", "--tag"])
  assert.ok(doc.includes(flag), `README documents ${flag}`);
console.log("c4 ok");
