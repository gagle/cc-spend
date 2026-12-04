import assert from "node:assert/strict";

import { cli } from "./lib.mjs";

const run = await cli();
run("add", "Call", "mum");
run("add", "Pay", "rent", "--priority", "high");
run("add", "--priority", "low", "Water", "plants");
assert.deepEqual(run("add", "x", "--priority", "urgent"), {
  code: 1,
  out: "invalid priority: urgent",
});
assert.deepEqual(
  run.stored().map((task) => [task.title, task.priority]),
  [
    ["Call mum", "normal"],
    ["Pay rent", "high"],
    ["Water plants", "low"],
  ],
);
assert.equal(run("list").out, "[ ] 1 Call mum\n[ ] 2! Pay rent\n[ ] 3 Water plants");
console.log("c2 ok");
