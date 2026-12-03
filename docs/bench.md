# `bench`: did a change consume less?

`bench run` runs a prompt, or ordered prompt steps, headless (`claude -p`) under a label and keeps
every metric of every run.
`bench compare` puts two labels side by side and says whether the change consumes less. The change is
anything a run reads: a skill, CLAUDE.md, rules, settings, hooks, MCP servers, env vars, claude args.
Code: `src/bench.ts` (pure: args, metrics, comparison, render), `src/bench-run.ts` (git, spawn, files).

```
bench run <name> --label <l> (--prompt <text> | --prompt-file <path>)…  [--until "<cmd>" [--max-steps <n>]]
  │
  ├─ snapshot: one commit of the whole working copy (tracked edits + untracked, ignored left out),
  │            built in a throwaway index; the user's index, branch and files are not touched
  ├─ fingerprint: claude --version, prompt hash, git tree, claude args, env, user config hashes
  ├─ per run (warm-ups first): reset the bench worktree to the snapshot, empty the scratch folder
  │     ├─ per step: claude -p --output-format json --session-id <uuid> --max-budget-usd <budget> [args]
  │     │     prompt on stdin; result JSON from stdout; transcript by session id
  │     ├─ --until "<cmd>" ≠ 0 → the last step again (up to --max-steps)
  │     └─ steps summed into the run (sumSteps)
  ├─ --check "<cmd>" in the same folder after the last step
  └─ ~/.config/cc-spend/bench/<name>/<label>.json   (a later run of the label replaces it)

bench run <name> --label <new> --baseline <old> [flags]
  └─ <old>'s recipe (prompts, until, model, runs, check, env, claude args) + flags typed now
     → bench run as above → compare <old> <new> on stdout · exit 1: consumes more / not comparable / no run counted

bench compare <name> [<a> <b>]   (no labels: oldest label → newest)
  └─ medians of the runs that count · Δ · tools · $ by skill · what changed · verdict
```

## Runs

- **Worktree** (default): `~/.config/cc-spend/bench/<name>/work`, one path for every run and label, so
  the folder named in the system prompt never changes. Before each run: `checkout --force` to the
  snapshot and `clean -fdx`, so a run that edits files never changes the next one's start. Not in a git
  repository → error. Ignored files (`node_modules`, `.env`, a gitignored `settings.local.json`) are not
  in the worktree, and project memory (`~/.claude/projects/<folder>/memory`) follows the folder: a
  `--check` that needs dependencies must install them.
- **`--in-place`**: runs in the current folder with nothing reset. For prompts that do not edit files.
- **Steps**: repeat `--prompt` / `--prompt-file` for ordered steps. Each step is a new headless session
  in the same folder; nothing is reset between steps, so step 2 sees what step 1 wrote. `--until "<cmd>"`
  runs in the run's folder after the given steps and repeats the last step while it exits ≠ 0, up to
  `--max-steps` steps in all (1 to 50, default 10, only with `--until`). More given steps than
  `--max-steps`: all run, `--until` is checked once. A step that does not succeed ends the run; a run
  whose `--until` never passed does not count (`until not met after <n> steps`).
- **Scratch** (`CC_SPEND_BENCH_SCRATCH`): `~/.config/cc-spend/bench/<name>/scratch`, emptied before each
  run, outside the worktree, for files a run makes but must not leave in the repo (e.g. a nested git
  repository that `clean -fdx` skips). `--env` wins over it.
- **Label sums** (`sumSteps`): a multi-step run's `result` and `metrics` are the sums of its steps
  ($, tokens, turns, tool calls, durations); `first context`, TTFT and the session id are step 1's,
  `peak context` is the largest step's, and the result subtype / error is the first step that did not
  succeed. The label JSON keeps every step under `steps`. One step without `--until` hashes the prompt as
  before, so earlier labels still compare.
- **Warm-up** (`--warmup`, default 1): runs whose numbers are kept but never compared. Measured: two
  identical runs, the second read 8.3k tokens from the first's prompt cache and cost 37% less. Even after
  a warm-up the cache state varies, so `context sent tok` (input + cache read + cache write) is the
  cache-independent row.
- **Env**: the child gets this process's env plus `--env`, minus the parent session's own variables
  (`CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_CHILD_*`, `CLAUDE_CODE_MESSAGING_*`, …: `SESSION_VARS`). A shell
  alias around `claude` (a proxy wrapper, extra env) is not seen: pass `--claude <path>` and `--env`.
- **`--budget`** (default $2) goes to `--max-budget-usd` per step; the first line prints the most the
  whole bench can cost (runs × most steps × budget).
- A run **counts** (`runProblem`) when the result is `success`, nothing was denied, the transcript was
  found, `--until` passed and `--check` exited 0. Headless runs cannot answer a permission prompt: pass a permission mode
  after `--`.

## Baseline (`--baseline`)

For improving a harness (skills, CLAUDE.md, hooks, MCP servers, env): measure a real task once, then
re-measure after each change with one short command.

```sh
cc-spend bench run my-task --label base --prompt "<a real task>" --runs 5 --check "pnpm test" \
  -- --permission-mode bypassPermissions          # once
# change a skill, CLAUDE.md, a hook, an env var…
cc-spend bench run my-task --label try1 --baseline base   # same prompt and flags, then the verdict
```

- Every label saves its **recipe** (`BenchRecipe`, `recipeOf`): the prompt texts (files already read),
  `--until`, `--max-steps`, `--runs`, `--warmup`, `--model`, `--budget`, `--check`, `--env`, `--in-place`,
  the claude args. `--claude` is not kept (a path on one machine).
- `withBaseline`: a flag typed on the `--baseline` command line wins; `--env` adds to the baseline's env;
  claude args after `--` replace the baseline's. A `--prompt` typed here replaces the steps, so the
  verdict says `not comparable`.
- `runAgainstBaseline` prints the comparison on stdout (progress on stderr). Exit 0 on `consumes less`
  and `no clear change`, 1 on `consumes more`, `not comparable`, or no run counted: a CI step or a script
  can stop a change that costs more.
- A label saved before recipes existed cannot be a baseline: run it again with its prompt.

## Reproduce the README numbers

Clean env (no proxy, no user alias), Opus, `--check` must pass for a run to count. The `/spec` arm, from
this repo (`<spec-tool.mjs>` is `~/.claude/skills/spec/spec-tool.mjs`, `<scratch>` is
`~/.config/cc-spend/bench/spec-vs-direct/scratch`):

```sh
cc-spend bench run spec-vs-direct --label direct --prompt "<request>" \
  --model opus --runs 3 --budget 6 --check "pnpm lint && pnpm typecheck && pnpm test" \
  -- --permission-mode bypassPermissions
cc-spend bench run spec-vs-direct --label spec --prompt "/spec <request>" \
  --prompt "Follow the main.md of the only spec folder under <scratch>: run the next task, then stop." \
  --until 'node <spec-tool.mjs> --spec "$(ls -d "$CC_SPEND_BENCH_SCRATCH"/*/ | head -1)" resume | grep -q "Spec done"' \
  --max-steps 12 --env SPEC_HOME=<scratch> \
  --model opus --runs 3 --budget 6 --check "pnpm lint && pnpm typecheck && pnpm test" \
  -- --permission-mode bypassPermissions
cc-spend bench compare spec-vs-direct direct spec
```

Subagent model: a clone with three Explore subagents in the prompt, user hooks off
(`-- --settings '{"disableAllHooks":true}'`), labels `opus` and `sonnet-force`, the second with
`--env CLAUDE_CODE_SUBAGENT_MODEL=sonnet --env CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`, 5 runs each.

## Metrics (`METRICS`)

| Row                     | Source                                                                        |
| ----------------------- | ----------------------------------------------------------------------------- |
| $ (cc-spend)            | transcript turns priced by `src/pricing.ts`, repeated lines counted once      |
| $ (Claude Code)         | `total_cost_usd` of the result                                                |
| $ subagents             | turns in `subagents/` transcripts                                             |
| context sent tok        | input + cache read + cache write                                              |
| input/output/cache tok  | transcript turns                                                              |
| first context           | the earliest main-thread request: system prompt, CLAUDE.md, tools, the prompt |
| peak context            | largest main-thread request                                                   |
| turns                   | `num_turns` of the result                                                     |
| tool calls, tool output | `tool_use` blocks by name; text length of `tool_result` blocks                |
| compactions             | `compact_boundary` lines                                                      |
| wall time, API time     | `duration_ms`, `duration_api_ms` of the result                                |
| $ by skill / MCP        | Claude Code's `attributionSkill` / `attributionMcpServer` on a turn           |

## Verdict (`compareLabels`)

On $ (cc-spend) medians: `consumes less` / `consumes more` when the medians differ by more than half
the two labels' run spreads (max − min) together, else `no clear change`. One run per label has no
spread; the verdict says so. Different prompt hashes → `not comparable`. `changed:` lists every
fingerprint entry that differs, with the repo paths from `git diff-tree` between the two snapshots.
`--json` prints the whole comparison.
