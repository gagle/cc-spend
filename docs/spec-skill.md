# /spec skill

cc-spend ships a Claude Code skill, `/spec`, next to the CLI: the CLI shows where the money goes, the skill cuts the
turns that spend it. `/spec <change request>` plans a change as frozen tasks in a spec folder, then runs them in the same session
(`--plan-only` stops after the plan); any later session continues from the folder's main.md after `/clear`. The skill's own rules live in
`assets/skills/spec/SKILL.md`; this doc covers how cc-spend ships and installs it.

## Files

| Asset                                  | Installed as                              | Role                                                                                                                                                                                                                            |
| -------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets/skills/spec/SKILL.md`          | `~/.claude/skills/spec/SKILL.md`          | the skill: planning procedure, task file template, models, quality checks (loaded only by `/spec`)                                                                                                                              |
| `assets/skills/spec/spec-tool.mjs`     | `~/.claude/skills/spec/spec-tool.mjs`     | the main.md protocol (`mainMd`) and the spec folder bookkeeping: `new`, `begin`, `finish`, `run`, `next`, `add`, `state`, `log`, `status`, `task`, `checkpoint`, `show`, `commit`, `resume`, `verify`, `repeats`, `--self-test` |
| `assets/skills/spec/context-check.mjs` | `~/.claude/skills/spec/context-check.mjs` | context size, usage limits and checkpoint verdict from `cc-spend live --json --session <id>` (transcript fallback), exit 0/2/3/4                                                                                                |

Both scripts are Node stdlib only (cc-spend already requires Node, Python is not on every Windows machine).
`SKILL.md` is excluded from prettier (`.prettierignore`): padded tables would cost tokens on every `/spec`.

## Install (`src/skill-install.ts`)

`cc-spend init` asks `Install/update the /spec skill? …` after the statusline question, then calls `installSpecSkill`:

1. Stamp the templates: `__SKILL_DIR__` → the absolute skill folder with forward slashes (the commands in
   `SKILL.md` then work in bash and PowerShell), `__CC_SPEND_BIN__` → this package's `bin/cc-spend.js` as a JS string
   literal (`context-check.mjs` runs it with `process.execPath`; a bare `cc-spend` is `cc-spend.cmd` on Windows).
2. One content hash over the three stamped files is stamped into each marker (`cc-spend:managed v<8-hex>`), so a
   change in any file, or a moved package, counts as a new version.
3. `SKILL.md` already has the marker → rewrite only the files whose marker version differs; no prompt.
   No marker (no skill, or a user's own `spec` skill) → confirm (pre-answered by `init`), back up each file it
   replaces (`<file>.bak_<ms>`), write all three.

Only the three files are written. Other files in the folder (an older `spec-tool.py`, `.state/`) are left alone, so
specs created by an earlier copy of the skill keep working.

`cc-spend statusline` calls `installSpecSkill` with a confirm that answers no: a managed skill updates
silently, a missing or foreign one stays as it is. `doctor` compares the installed marker with the shipped
version (`specSkillStatus`, `checkSpecSkill` in `src/doctor.ts`).

`cc-spend uninstall` calls `uninstallSpecSkill`: when `SKILL.md` carries the marker, it removes each of the three
files that still carries it, plus `.state/`, then the folder if it is empty. Spec folders are user data and stay.

## Footprint

Every token the skill puts in a context is re-sent on each later turn, so the text is kept small:

- `SKILL.md` holds only what planning needs (about 6 KB). The main.md protocol is not in it: `new` writes main.md
  from `mainMd` in `spec-tool.mjs` (about 4 KB, with `ST` / `CC` set to the absolute commands of this folder), so the
  planning session never reads or copies it.
- A task makes two bookkeeping calls: `begin` (picks the task, sets it `DOING`, prints its file, the newest
  checkpoint section, context.md's Read first and the entries the two cite, so no session opens context.md whole)
  and `finish` (status, Current state, log line, repeats when on, commit, resume line). The resume line names no
  file, only `main.md`, the task id and its Model cell.
- Sessions run tasks back to back: a task is a unit of work and proof, not of context. A fresh session costs its
  start written to the cache plus the code read again, so one starts only past `NEW_TASK_MAX` (200k) at a task
  boundary or on a model change; an effort change (`opus low`) does not stop a session.
- Checks are text (exit codes, counts, one-line pass): a screenshot only when a text check failed.
- `context-check.mjs` runs as a prefix of a step's own Bash command (`CC; <cmd>`), not as its own call; the command
  keeps its exit code and the check's status word (`ok`, `new-session`, `checkpoint`, `limit:`, `compacted`) is in
  the output.

Measured against the earlier skill: `benchmarks/pelican-aaa/README.md`.

## Unattended run

`spec-tool.mjs run [--max N] [--claude PATH] [-- <claude args>]` does what a person does after each turn: a fresh
`claude -p "<resume line>" --model <task model>` per turn (`--effort <e>` when the Model cell is `opus low`
and the like) (`SPEC_AUTO=1`: the protocol's model check is skipped, the
runner already chose the model). It stops with exit 0 when `resume` says `Spec done`, exit 3 when the next task waits
on the user (GATE, BLOCKED), exit 1 when claude fails or a turn adds no commit to the spec folder (nothing moved), or
after `--max` turns (30). Headless sessions cannot answer permission prompts: pass the mode after `--`.

`cc-spend bench run --next-prompt "<cmd>"` does the same inside a benchmark (each repeated step's prompt is the
command's stdout, the resume line).

## Spec folders

`spec-tool.mjs new "<words>"` creates `<SPEC_HOME>/<YYYY-MM-DD>-<slug>/` with main.md, context.md (empty sections),
tasks.md (header), log.md and `tasks/`, adds `-2`, `-3`… instead of overwriting, runs `git init` and prints the
absolute path. `SPEC_HOME` defaults to `~/.claude/specs` (`os.homedir()`, the same
on every OS). The model never builds the path by hand. Why this location: `adrs/2026-11-25-spec-skill.md`.

`context-check.mjs` keeps per-session state in `.state/<session>.json` inside its own folder (last tokens,
the checkpoint mark, the newest `compact_boundary` id); files idle for 7 days are removed. It reads only the
last 4 MB of the transcript. A compaction is a new `compact_boundary` system row since the last run; without
one (no transcript), a 30k token drop counts instead. The window is the model's (`windowOf`: a `[1m]`
suffix or a 1M-native model, capped by `CLAUDE_CODE_AUTO_COMPACT_WINDOW`); `checkpoint` comes 30k before the
auto-compact trigger (window − 33k), so about 937k on a 1M window, 137k on 200k; `new-session` past 200k (or 50k
before the checkpoint on a small window). It also exits 2 when `live --json` shows a 5h / 7d window at
90 %, or at 75 % and running out within 20 min (not `stale`, not already reset), or `budget.monthSpent` at 95 % of `monthCap`.
Each such hit (window + its reset time, or the local month) fires once across sessions: `--mark` adds it to
`.state/limits.json`.

`spec-tool.mjs` behaviour the protocol relies on:

- `begin` exits 3 with the resume line when no task can run (done, `GATE`, `BLOCKED`); a `DOING` task stays `DOING`
  and logs a new `DOING since` line (the start `repeats` counts from).
- `finish` commits with the message `T<nn> <status>`; with `Repeats: on` in context.md it runs `repeats` first (a
  missing session id prints `Repeats: skipped (…)` instead of failing).

- `resume` with open tasks but none runnable (all `BLOCKED`, or `Needs` waiting on one) prints
  `no task can run (waits on the user: …)`, never `Spec done`.
- `commit` refuses a modified, deleted or renamed non-`TODO` task file; commits run with the spec folder's own
  (empty) hooks dir, no signing, and a fallback identity, so the user's global git hooks never fire there.
- `verify` counts a path only with two segments (`/clear` is not one) and a SHA only as a free-standing hex
  word with a digit and a letter (not `1000000`, not a piece of a path or UUID).
- `add` gives `U` ids in `Request`; sections without an id letter need `--id`.
- A `|` in a title or evidence is escaped as `\|`; rows split on unescaped `|` only.
- `checkpoint T<nn> -` reads the body from stdin.
- A checkpoint section needs a `Knowledge:` line (`none` allowed); `verify` checks that every id in it exists in
  context.md and every `notes/…` file in it exists in the spec folder. `show <ids>` prints only those
  context.md entries (with their indented lines), exit 1 when one is missing: a resumed session loads what it
  learned without re-reading code or context.md whole.

## Repeated operations (opt-in)

`/spec --repeats <request>` (or the request in words) writes `Repeats: on («…»)` to context.md Rules. The
main.md protocol is the same for every spec; `finish` runs `spec-tool.mjs repeats T<nn>` only when that rule is
there.

- `status T<nn> DOING` appends `T<nn> DOING since <ISO>` to log.md (always, also when repeats are off).
- `repeats T<nn>` takes the newest such line and the session id (`--session`, else `$CLAUDE_CODE_SESSION_ID`). It
  runs `cc-spend repeats --session <id> --since <ISO> --json` with the stamped bin (`__CC_SPEND_BIN__`, as in
  `context-check.mjs`). It appends one section to `automations/T<nn>.md` (one line per group, then one
  `- seq <n>× $<x> <step> → <step>` line per repeated sequence; a group line ends with `· repo <path>`, or
  `· repos <p1> (n), <p2> (m)`, the repo its calls act on, where an accepted script goes) and prints
  `Repeats: <n> script candidates, est. $<x> → automations/T<nn>.md` or `Repeats: none`.
- `repeats --project <dir>` (planning, once per repo) does the same over the last 30 days → `automations/repo.md`.
- The final message offers the candidates. An accepted one becomes an `opus` task. The task writes the script in
  the repo and names it in the repo's CLAUDE.md «Tools» line or a skill, so later tasks and specs use it.

Grouping and the $ estimate: `docs/repeats.md`.

## Tests

- `src/skill-install.spec.ts`: stamping, fresh / managed / foreign install, decline, uninstall, and the installed
  tools' `--self-test` runs.
- `e2e/cli.spec.ts`: installs from `dist/` into a sandbox HOME and runs both self-tests plus `new` on every CI OS.
