import assert from "node:assert/strict";
import { test } from "node:test";

import { formatTasks } from "../src/format.js";
import { addTask, completeTask, openTasks } from "../src/tasks.js";

test("add numbers tasks from 1 and trims the title", () => {
  const tasks = addTask(addTask([], " Pay rent "), "Call mum");
  assert.deepEqual(
    tasks.map((task) => [task.id, task.title]),
    [
      [1, "Pay rent"],
      [2, "Call mum"],
    ],
  );
  assert.throws(() => addTask([], "  "), /title is empty/);
});

test("complete marks one task; open leaves it out", () => {
  const tasks = completeTask(addTask(addTask([], "a"), "b"), 1);
  assert.deepEqual(
    openTasks(tasks).map((task) => task.id),
    [2],
  );
  assert.throws(() => completeTask(tasks, 9), /no task 9/);
});

test("format", () => {
  assert.equal(formatTasks([]), "no tasks");
  assert.equal(formatTasks([{ id: 1, title: "a", done: true }]), "[x] 1 a");
});
