import assert from "node:assert/strict";

import { cli } from "./lib.mjs";

const run = await cli();
assert.deepEqual(run("count"), { code: 0, out: "0" });
run("add", "a");
run("add", "b");
run("add", "c");
run("done", "2");
assert.deepEqual(run("count"), { code: 0, out: "2" });
assert.deepEqual(run("count", "--all"), { code: 0, out: "3" });
console.log("c1 ok");
