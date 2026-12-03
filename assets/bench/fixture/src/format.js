// How tasks look in the terminal.

export function formatTask(task) {
  return `[${task.done ? "x" : " "}] ${String(task.id)} ${task.title}`;
}

export function formatTasks(tasks) {
  return tasks.length === 0 ? "no tasks" : tasks.map(formatTask).join("\n");
}
