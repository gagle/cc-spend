# tasks

A small to-do list on the command line. Tasks live in `tasks.json` in the current folder.

```sh
node src/cli.js add Pay rent   # added 1
node src/cli.js done 1         # done 1
node src/cli.js list           # open tasks
node src/cli.js list --all     # every task
```

Tests: `npm test` (Node's built-in test runner, no dependencies).
