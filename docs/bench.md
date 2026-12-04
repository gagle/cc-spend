# `bench`: did a change consume less?

`bench run` runs a prompt, or ordered prompt steps, headless (`claude -p`) under a label and keeps
every metric of every run.
`bench compare` puts two labels side by side and says whether the change consumes less. The change is
anything a run reads: a skill, CLAUDE.md, rules, settings, hooks, MCP servers, env vars, claude args.
Code: `src/bench.ts` (pure: args, metrics, comparison, render), `src/bench-run.ts` (git, spawn, files).

```
bench run <name> --label <l> (--prompt <text> | --prompt-file <path>)…  [--until "<cmd>" [--max-steps <n>] [--next-prompt "<cmd>"]]
  │
  ├─ snapshot: one commit of the whole working copy (tracked edits + untracked, ignored left out),
  │            built in a throwaway index; the user's index, branch and files are not touched
  ├─ fingerprint: claude --version, prompt hash, git tree, claude args, env, user config hashes
  │              (in folders, dot entries and manifest.json are not hashed: tools rewrite them each run)
  ├─ per run (warm-ups first): reset the bench worktree to the snapshot, empty the scratch folder
  │     ├─ per step: claude -p --output-format json --session-id <uuid> --max-budget-usd <budget> [args]
  │     │     prompt on stdin; result JSON from stdout; transcript by session id
  │     ├─ --until "<cmd>" ≠ 0 → the last step again (up to --max-steps); with --next-prompt its
  │     │     prompt is that command's stdout (a /spec resume line), empty stdout → the last prompt
  │     └─ steps summed into the run (sumSteps)
  ├─ --check "<cmd>" in the same folder after the last step
  └─ ~/.config/cc-spend/bench/<name>/<label>.json   (a later run of the label replaces it)

bench run <name> --label <new> --baseline <old> [flags]
  └─ <old>'s recipe (prompts, until, model, runs, check, env, claude args) + flags typed now
     → bench run as above → compare <old> <new> on stdout · exit 1: consumes more / not comparable / no run counted

bench compare <name> [<a> <b>]   (no labels: oldest label → newest)
  └─ what ran (claude version, models billed) · medians of the runs that count (incl. $ and wall time)
     · Δ · tools · $ by skill · what changed · verdict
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
  whose `--until` never passed does not count (`until not met after <n> steps`). `--next-prompt "<cmd>"`
  (only with `--until`): each step after the given ones gets the command's trimmed stdout as its prompt,
  so a `/spec` run sends each fresh session the resume line the last one printed, as a person would; it
  is part of the prompt hash and the recipe.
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
  (`CLAUDE_PID`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_CHILD_*`, …: `SESSION_VARS` in `src/bench.ts`); they
  are not in the fingerprint either, so a bench started from another session matches. A shell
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
  `--until`, `--max-steps`, `--next-prompt`, `--runs`, `--warmup`, `--model`, `--budget`, `--check`, `--env`, `--in-place`,
  the claude args. `--claude` is not kept (a path on one machine).
- `withBaseline`: a flag typed on the `--baseline` command line wins; `--env` adds to the baseline's env;
  claude args after `--` replace the baseline's. A `--prompt` typed here replaces the steps, so the
  verdict says `not comparable`.
- `runAgainstBaseline` prints the comparison on stdout (progress on stderr). Exit 0 on `consumes less`
  and `no clear change`, 1 on `consumes more`, `not comparable`, or no run counted: a CI step or a script
  can stop a change that costs more.
- A label saved before recipes existed cannot be a baseline: run it again with its prompt.

## Suite (`bench suite`, `bench curve`)

Graded tasks that anyone can run in minutes, on the same start: for a baseline of a harness, and to see
from which task size `/spec` pays off. Files: `assets/bench/` (fixture repo, `cases.json`, hidden checks),
code `src/bench-run.ts` (`runSuite`, `suiteRunArgs`, `curveBench`), `src/bench-curve.ts` (pure report).

```
bench suite <name> [--label base] [--arm direct] [--arm spec] [--case c1]… [--runs 2]
  ├─ fixture: copy assets/bench/fixture → ~/.config/cc-spend/bench/<name>/fixture, git init + 1 commit
  │           (same files and commit every time: every person and every suite starts alike)
  ├─ per case × arm: bench <name>.<case>, label <label>.<arm>
  │     direct: the case prompt, one session, on --model (sonnet)
  │     spec:   "/spec <prompt>" on --plan-model (opus: the skill does not plan on sonnet), then
  │             "run the next task" steps on --model until spec-tool resume says "Spec done"
  │             (--max-steps 8; SPEC_HOME = the bench scratch dir)
  ├─ check: node --test (the fixture's tests, also the ones the model wrote)
  │         && node assets/bench/checks/<case>.mjs (hidden acceptance test of the asked behaviour)
  ├─ rounds interleaved: every case × arm once, then again (cache and time of day hit all alike)
  ├─ round 1 with no counted run in a case × arm → stop (the rest would be paid for nothing)
  ├─ a label with the same fingerprint and recipe is topped up: --runs 3 later runs one round more,
  │  and a re-run after dropped runs (api_error) runs only those; a label saved with another setup
  │  → error naming what changed, nothing runs, the saved runs stay
  └─ bench curve <name>: the report below
```

| Case | Complexity | Asked                                                   | Hidden check tests                               |
| ---- | ---------- | ------------------------------------------------------- | ------------------------------------------------ |
| c1   | 1          | `count` command                                         | open and all counts                              |
| c2   | 2          | `--priority` with validation, `!` in list               | stored values, error text, line format           |
| c3   | 3          | `--due` with date validation, sort, `--overdue`, README | Feb 30 rejected, order, overdue, README mentions |
| c4   | 4          | c3 + repeatable `--tag`, `list --tag`                   | dedupe and lowercase, filter, combined format    |
| c5   | 5          | priority + due + tags + `find` + `export --csv`, README | all of the above, CSV quoting                    |

`bench curve <name> [--baseline <label>] [--json | --mermaid]` reads every label of `<name>.<case>`:
median $ (min-max, counted runs, `-n` dropped) per case and label; `x.spec ÷ x.direct` (same harness,
two ways to prompt); every other label `÷ <baseline>.<same arm>` (same prompt, a harness change); a
`claude <version> · models:` line (models each label billed); turns, peak context and wall time; an ASCII chart (`d` direct, `s` spec, digits for other labels, `*` a shared spot).
"proven" = every run of one label is on one side of every run of the other. `--mermaid` prints an
`xychart-beta` block for a README.

What to compare (one bench name per question; each command is one label):

| Question                                   | Commands                                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| From which task size does `/spec` pay off? | `bench suite s --arm direct --arm spec`                                                                                       |
| Did my CLAUDE.md / skill / hook help?      | `bench suite h` (base), change it, `bench suite h --label try`                                                                |
| Sonnet or Opus for this kind of work?      | `bench suite m --label sonnet`, `bench suite m --label opus --model opus --baseline sonnet`                                   |
| Subagents on Sonnet?                       | `bench suite a`, `bench suite a --label sub --env CLAUDE_CODE_SUBAGENT_MODEL=sonnet --env CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` |
| User hooks off?                            | `bench suite k`, `bench suite k --label nohooks -- --permission-mode bypassPermissions --settings '{"disableAllHooks":true}'` |
| Only the small or the medium cases?        | add `--case c1 --case c2` (or `--case c4 --case c5`)                                                                          |

Claude args after `--` replace the default `--permission-mode bypassPermissions` (headless runs cannot
answer a prompt; the tasks are ours, in a throwaway fixture). The fixture has no CLAUDE.md: what the runs
see beyond it is your harness (`~/.claude`: CLAUDE.md, skills, hooks, MCP servers, settings).

### Measured: `/spec` vs direct by task size (2026-12-03)

`bench suite curve --arm direct --arm spec --runs 2`, clean env, Claude Code 2.1.331, personal Pro account.
Direct: one session on Sonnet. Spec: `/spec` plans on Opus, task steps on Sonnet. Every counted run of both
arms passed `node --test` and the hidden check.

| Case | Direct $ (min-max) | `/spec` $ (min-max) | `/spec` ÷ direct | Turns  | Wall time  |
| ---- | ------------------ | ------------------- | ---------------- | ------ | ---------- |
| c1   | $0.14 (0.12-0.17)  | $0.66 (0.58-0.74)   | 4.6×, proven     | 5 → 16 | 12s → 73s  |
| c2   | $0.13 (0.13-0.13)  | $0.54 (0.35-0.74)   | 4.3×, proven     | 4 → 17 | 17s → 98s  |
| c3   | $0.15 (0.13-0.16)  | $0.74 (0.72-0.76)   | 5.1×, proven     | 5 → 22 | 25s → 133s |
| c4   | $0.17 (0.17-0.17)  | $0.88 (0.88-0.89)   | 5.3×, proven     | 4 → 17 | 34s → 132s |
| c5   | $0.21 (0.21-0.21)  | $0.87 (0.78-0.96)   | 4.2×, proven     | 7 → 19 | 47s → 148s |

Read: on small and medium tasks `/spec` costs 4 to 5 times a direct prompt, the gap does not close from c1
to c5, and the work passes the same checks. The plan step on Opus is 51% to 74% of a spec run's $. Where
`/spec` pays off (a task too big for one context window) is outside this suite by design: such a task
costs dollars per run. Runs dropped: c4 spec, c5 direct and c5 spec lost one run each to `api_error` at
the end of the first grid; a second `bench suite` ran only those. A bug in that top-up (fixed: the
fingerprint held `CLAUDE_PID`, and the skills hash held `/spec` state files) re-ran c1 and c2 direct from
scratch, so their runs are from the afternoon, the rest from the morning.

## The README benchmark: plan and checks

**Plan.** Each test takes one cost tip from the Claude Code docs (`docs/claude-code-upstream/costs.md`,
`docs/claude-code-upstream/best-practices.md`) and runs one task in two arms: A without the tip, B with
it. Nothing else changes. Each arm is one label of one bench, run 3 to 5 times after one warm-up. Before
the paid runs, one probe run checks that the tip is really in effect (a run where it is not proves
nothing). The labels of one bench run with no commit between them, so the repo snapshot is the same.

**Setup for all tests.** Claude Code 2.1.331, 2026-11-26 to 2026-12-02, personal Pro account. Clean env:
no proxy (`ANTHROPIC_BASE_URL` unset), no user shell alias, no experimental flags. Headless runs need
`-- --permission-mode bypassPermissions`. $ is the API-equivalent price of the transcripts.

| Test (bench)                         | Task (prompt)                                                                                                         | Arm A → arm B                                                                                     | Model     | Runs  | `--check`                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------- | ----- | ---------------------------------------------------------------------- |
| Subagent model (`r1-heavy-clone`)    | "Start three Explore subagents in parallel", each maps one area of `src/`, then two sentences each; no edits          | `CLAUDE_CODE_SUBAGENT_MODEL=opus` → `=sonnet` + `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`              | Opus main | 5 + 5 | none (read-only)                                                       |
| `/spec` vs direct (`spec-vs-direct`) | "Add --by weekday to cc-spend report…": code, help text, a doc, specs, a test plan row, 100% coverage                 | one direct prompt → `/spec <same request>`, then "run the next task" steps until the spec is done | Opus      | 3 + 3 | `pnpm install --offline … && pnpm lint && pnpm typecheck && pnpm test` |
| CLAUDE.md size (`r12-claude-md`)     | "Which function decides the 5h percentage the statusline shows…? Answer with file path, function name, one sentence." | repo CLAUDE.md 4590 bytes → 2313 bytes (one section moved to a file read on demand)               | Sonnet    | 3 + 3 | none (read-only)                                                       |

**Checks on every run** (`runProblem`; a run that fails one is dropped, not averaged in):

1. Same start: the worktree is reset to the snapshot before each run.
2. Claude's result is `success`, no permission was denied, the transcript was found.
3. `--check` exited 0 (the `/spec` test: both arms passed lint, typecheck and every test, every run).
4. `changed:` in `bench compare` lists only the tip under test (env vars, or the two CLAUDE.md files).

**Checks per test**, read from the label JSON:

- Subagent model: every counted run made 3 or more `Agent` calls and had subagent $ above 0; the Sonnet
  arm's `byModel` holds `claude-sonnet-5-5`, the Opus arm's holds only `claude-opus-5-5`.
- `/spec`: step 1 made a spec folder in the scratch dir with no question asked; every spec run took 2
  steps (plan + 1 task); task steps were told to stay on the session model, so the spec arm's $ is an
  upper bound when the plan asked for a Sonnet task.
- CLAUDE.md: predicted change in `first context` = bytes removed ÷ 4 = −569 tokens; measured −840.

**Theory vs measured.**

| Tip       | Predicted                                       | Measured                                                  |
| --------- | ----------------------------------------------- | --------------------------------------------------------- |
| Subagents | −50% subagent $ (Sonnet bills half of Opus)     | −54% subagent $; −29% whole bill                          |
| CLAUDE.md | −569 tokens at session start (bytes ÷ 4)        | −840 tokens: this markdown runs about 2.7 bytes per token |
| `/spec`   | plan mode adds overhead on small changes (docs) | +158% $, +105% turns, +135% context sent                  |

**"Proven" in the README.** Every counted run of one arm cost less than every counted run of the other:
subagent $ Opus $0.415-$0.530 vs Sonnet $0.170-$0.250; `/spec` $1.43-$2.23 vs direct $0.79-$0.89. This is
stricter than the `bench compare` verdict, which works on total $ only and says `not comparable` for the
`/spec` test because the two arms' prompts differ by design. The other two rows overlap (whole bill of the
subagent test, CLAUDE.md test): `no clear change`, so the README does not claim them.

**Runs thrown away, and why** (none of their numbers are in the README):

- Subagent test, first try: 0 subagents ran. The repo CLAUDE.md forbids subagents, so Claude read the
  files itself. Fix: a clone of the repo with that sentence removed, same file in both arms.
- Second try: the user's global `PreToolUse` hook blocked every `Agent` call. Fix:
  `-- --settings '{"disableAllHooks":true}'` in both arms.
- `/spec` arm, first full try: all 3 runs stopped at the usage limit (`api_error`). The arm ran again on
  the same commit.

**Limits.** Arm A ran before arm B, and in the subagent test the cost of both arms fell run by run (cache
state, order), so alternating A B A B is the next upgrade. 3 to 5 runs per arm, one repo, one task per tip.
Not tested yet: `/spec` on work too large for one session (where it is meant to save), a 1-hour prompt cache.

**Pelican test** (open-ended prompt, empty repo, no user config, bare vs bare + `/spec` only): plan, arms,
per-run numbers, pages and videos in `benchmarks/pelican/README.md`; `benchmarks/pelican/run.sh` reruns it.
**AAA pelican test** (a multi-module game too big for one 200k context; the `/spec` arm runs unattended with
`--next-prompt`): `benchmarks/pelican-aaa/README.md`, with the spec folder the run wrote; `benchmarks/pelican-aaa/run.sh`.

### Reproduce

From this repo, clean env, `<scratch>` = `~/.config/cc-spend/bench/spec-vs-direct/scratch`,
`<spec-tool.mjs>` = `~/.claude/skills/spec/spec-tool.mjs`:

```sh
cc-spend bench run spec-vs-direct --label direct --prompt "<request>" \
  --model opus --runs 3 --budget 6 --check "pnpm install --offline --frozen-lockfile --silent && pnpm lint && pnpm typecheck && pnpm test" \
  -- --permission-mode bypassPermissions
cc-spend bench run spec-vs-direct --label spec --prompt "/spec <request>" \
  --prompt "Follow the main.md of the only spec folder under <scratch>: run the next task, then stop." \
  --until 'node <spec-tool.mjs> --spec "$(ls -d "$CC_SPEND_BENCH_SCRATCH"/*/ | head -1)" resume | grep -q "Spec done"' \
  --max-steps 12 --env SPEC_HOME=<scratch> \
  --model opus --runs 3 --budget 6 --check "pnpm install --offline --frozen-lockfile --silent && pnpm lint && pnpm typecheck && pnpm test" \
  -- --permission-mode bypassPermissions
cc-spend bench compare spec-vs-direct direct spec
```

Subagent model, in a clone without the no-subagent rule:

```sh
cc-spend bench run r1-heavy-clone --label opus --prompt-file <three-explore-prompt.md> --model opus \
  --env CLAUDE_CODE_SUBAGENT_MODEL=opus --runs 5 --budget 1.5 \
  -- --permission-mode bypassPermissions --settings '{"disableAllHooks":true}'
cc-spend bench run r1-heavy-clone --label sonnet-force --baseline opus \
  --env CLAUDE_CODE_SUBAGENT_MODEL=sonnet --env CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1
```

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
