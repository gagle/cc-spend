// The command line. run(argv, file) returns { code, out } so tests need no child process.

import { pathToFileURL } from "node:url";

import { formatTasks } from "./format.js";
import { load, save } from "./store.js";
import { addTask, completeTask, openTasks } from "./tasks.js";

export function run(argv, file = "tasks.json") {
  const [command, ...rest] = argv;
  const tasks = load(file);
  switch (command) {
    case "add": {
      const next = addTask(tasks, rest.join(" "));
      save(file, next);
      return { code: 0, out: `added ${String(next.at(-1).id)}` };
    }
    case "done": {
      save(file, completeTask(tasks, Number(rest[0])));
      return { code: 0, out: `done ${rest[0]}` };
    }
    case "list":
      return { code: 0, out: formatTasks(rest.includes("--all") ? tasks : openTasks(tasks)) };
    default:
      return { code: 1, out: `unknown command: ${command ?? ""}` };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const { code, out } = run(process.argv.slice(2));
    console.log(out);
    process.exitCode = code;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
