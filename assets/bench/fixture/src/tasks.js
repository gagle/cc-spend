// Pure task list operations. A task: { id, title, done, created }.

export function addTask(tasks, title, now = new Date()) {
  const clean = title.trim();
  if (clean === "") throw new Error("title is empty");
  const id = tasks.reduce((max, task) => Math.max(max, task.id), 0) + 1;
  return [...tasks, { id, title: clean, done: false, created: now.toISOString() }];
}

export function completeTask(tasks, id) {
  if (!tasks.some((task) => task.id === id)) throw new Error(`no task ${String(id)}`);
  return tasks.map((task) => (task.id === id ? { ...task, done: true } : task));
}

export function openTasks(tasks) {
  return tasks.filter((task) => !task.done);
}
