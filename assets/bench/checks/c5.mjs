import assert from "node:assert/strict";

import { cli, readme } from "./lib.mjs";

const run = await cli();
run(
  "add",
  "Pay",
  "rent",
  "--priority",
  "high",
  "--tag",
  "Home",
  "--tag",
  "bills",
  "--due",
  "2000-01-01",
);
run("add", 'Say "hi", then', "leave", "--priority", "low");
run("add", "Far", "--due", "2999-12-31", "--tag", "home");
assert.equal(run("add", "x", "--priority", "urgent").out, "invalid priority: urgent");
assert.equal(run("add", "x", "--due", "2026-02-30").out, "invalid date: 2026-02-30");
assert.equal(run.stored().length, 3);
assert.equal(
  run("list").out,
  [
    "[ ] 1! Pay rent #home #bills (due 2000-01-01)",
    "[ ] 3 Far #home (due 2999-12-31)",
    '[ ] 2 Say "hi", then leave',
  ].join("\n"),
);
assert.equal(
  run("list", "--tag", "HOME").out,
  "[ ] 1! Pay rent #home #bills (due 2000-01-01)\n[ ] 3 Far #home (due 2999-12-31)",
);
assert.equal(run("list", "--overdue").out, "[ ] 1! Pay rent #home #bills (due 2000-01-01)");
run("done", "1");
assert.equal(run("find", "RENT").out, "[x] 1! Pay rent #home #bills (due 2000-01-01)");
assert.equal(run("find", "nothing").out, "no tasks");
assert.equal(
  run("export", "--csv").out,
  [
    "id,title,done,priority,due,tags",
    "1,Pay rent,true,high,2000-01-01,home;bills",
    '2,"Say ""hi"", then leave",false,low,,',
    "3,Far,false,normal,2999-12-31,home",
  ].join("\n"),
);
const doc = readme();
for (const word of ["--priority", "--due", "--overdue", "--tag", "find", "export"]) {
  assert.ok(doc.includes(word), `README documents ${word}`);
}
console.log("c5 ok");
