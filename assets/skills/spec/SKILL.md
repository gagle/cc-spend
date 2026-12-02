---
name: spec
description: Start a new change. Investigate read-only, then create a spec folder in ~/.claude/specs or $SPEC_HOME (main.md, context.md, tasks.md, one frozen file per task) and print the path of main.md. Stops after planning. Work continues from main.md, not from this skill.
argument-hint: "[--repeats] <full change request text>"
disable-model-invocation: true
---

<!-- cc-spend:managed v__CC_SPEND_VERSION__ -->

# /spec

`/spec` only starts a change. It plans and stops. Execution happens later in any session that is pointed at `main.md`.

If the argument is a path to an existing `main.md`: do not create anything. Read that file and follow its protocol.

Repeated operations (opt-in): the argument starts with `--repeats`, or the user asks in words to capture repeated or
similar operations. Then the spec records, after each task, the tool calls the model repeated (same call, or same shape
with other paths, numbers, strings) as proposals for deterministic scripts: a script runs without the model, so the
next run costs no tokens. Planning: add `Repeats: on («<user's words>»)` to context.md Rules, and after `new` run
`node __SKILL_DIR__/spec-tool.mjs --spec <folder> repeats --project <repo>` once per repo (last 30 days →
`automations/repo.md`); a candidate that would cut a task's turns becomes a task of this spec. Each line names the
git repo its calls act on (`· repo <path>`), not the session folder. Off by default.

Planning sets the cost of every later task, so it needs `opus` or `fable` (`fable` costs about 2× per token: plan on it only when the session already runs it). On any other model, stop before any work and ask the user to switch (or to reply "go on" for a small request). Tasks run on `opus` or `sonnet` only.

## Folder

```
<SPEC_HOME>/<YYYY-MM-DD>-<goal-slug>/   SPEC_HOME defaults to ~/.claude/specs
  main.md        glue: file map, protocol, current state (no task statuses)
  log.md         append-only log, one line per turn (not read each turn)
  tasks.md       only the status list of open tasks
  tasks-done.md  rows of DONE / SKIPPED / SUPERSEDED tasks (not read each turn)
  context.md     full knowledge: facts, decisions, tried, avoid, risks
  tasks/
    T01-<slug>.md   one frozen file per task/turn
  decisions/
    P01-<slug>.md   one file per pending decision: analysis, options, decision (not frozen)
  checkpoints/
    T01.md          one file per task with context checkpoints, one section per checkpoint
  notes/
    T01-<topic>.md  research too long for one context.md line (code map, call flow); opened by name only
  automations/
    T01.md          only with `Repeats: on`: repeated tool calls of the task → script proposals; repo.md for the repo
  .git/          local history, one commit per task, never pushed
```

Create it with `node __SKILL_DIR__/spec-tool.mjs new "<3 to 6 words naming the outcome>"`: it adds today's date,
never overwrites (adds `-2`), runs `git init` and prints the absolute path. Never build the path by hand.

## File contracts

| File | Holds | Written by | Rule |
| ---- | ----- | ---------- | ---- |
| `main.md` | file map, protocol, current state, resume line | every turn | No task statuses (they live in `tasks.md` / `tasks-done.md` only). Keep it short: it is read every turn. |
| `log.md` | one line per turn | every turn | Append-only. Never read by the protocol. |
| `tasks-done.md` | rows of closed tasks (`DONE`, `SKIPPED`, `SUPERSEDED`) | step 6 | Same columns as `tasks.md`. Read only to resolve a Need. |
| `tasks.md` | one row per task: Id, Task, Model, Needs, Status, Evidence, File | every turn | Status values: `TODO`, `DOING`, `DONE`, `BLOCKED <why>`, `SKIPPED <why>`, `SUPERSEDED by T<nn>`, `GATE <what>`. |
| `context.md` | all knowledge, with ids and dates | every turn that learns something | Append new ids. Never rewrite an entry silently: add an `Amended <date>:` line. |
| `tasks/T<nn>-*.md` | the exact context and instructions for one turn | created before the turn | Frozen once its status leaves `TODO`. Never holds status, model or result. |
| `checkpoints/T<nn>.md` | one section `## Checkpoint <k> (<date>)` per pause: steps done with evidence, step in progress, steps left, next command, WIP SHAs, knowledge index | the turn that hits the context limit or a usage limit | `k` counts from 1 per task. The newest section is the resume point. A section is never edited after a later one exists. |
| `notes/T<nn>-<topic>.md` | what was read and learned, when one `F` line is too short: per file the symbols, signatures, constants, data/control flow that matter | the turn that learns it (always before a checkpoint) | Facts, not history. Named in a checkpoint `Knowledge:` line; opened only when the next step needs it. Amend with a dated line. |
| `automations/T<nn>.md` | repeated tool calls of one task, one section per session: count, est. $, template, inputs | `spec-tool.mjs repeats T<nn>` only (with `Repeats: on`) | Never hand-edited. Read only to offer or plan a script. |
| `decisions/P<nn>-*.md` | one pending decision: evidence, analysis done, to investigate, options, recommendation, final decision | the turn that finds it, the turn that decides it | Written when found (protocol step 8). Status lives in the file. A decision a pending task needs gets an `opus` decide task placed in that task's `Needs`. |

Task ids are monotonic (`T01`, `T02`...). Never renumber, never reuse. Order comes from `Needs`.

`context.md` sections: `Read first` (the key `D` and `V` ids every new task must respect, max 10 lines, kept current when such an id is added), `Request` (verbatim, later additions as `U1`...), `Repos and state` (name, absolute path, base branch/SHA, work branch, MR), `Rules` (allowed, forbidden, gates authorized with the quoted words, conventions to read first), `Facts` (`F1`... with evidence and check date), `Assumptions` (`A1`... with how to verify), `Decisions` (`D1`... decision, why, rejected options), `Tried` (`X1`... what, result, why it failed), `Avoid` (`V1`...), `Risks and follow-ups` (`R1`..., out of scope), `Open questions` (`Q1`...).

## Procedure

1. Reference artifacts (files, logs, MRs, tickets) by absolute path or URL; do not paste their content. Redact secrets
   (tokens, keys, passwords, personal data) in every spec file.
2. Investigate read-only until every task is one bounded action: repos, branches, SHAs, files and symbols each task touches, existing MRs, tooling quirks. Record each verified fact with evidence (`path` + symbol, or command + result). Mark anything unverified `ASSUMED`.
3. Choose sensible defaults for open choices and record them as decisions. Ask the user only when a choice changes the task split and has no sensible default. If the user said "be autonomous", do not ask.
   Every other choice only the user can make: write it as `decisions/P<nn>-*.md` (protocol step 8) instead of asking.
   If a task needs the answer, put an `opus` decide task before the first such task and in its `Needs`.
4. Split for cost. Merge tiny tasks into one (every extra task can cost a cold session start). Order tasks so tasks with
   the same Model are adjacent (fewer model switches). Keep each task file under about 80 lines. Size each task so it
   fits in one session (about 50k tokens of growth, see Context checkpoints). Model `opus` (medium effort) unless the
   `sonnet` rule below clearly holds. Plan one MR per repo (see MR tracking): many tasks can feed one MR.
5. Create the folder (`new`, see Folder). Write `context.md` first, then one task file per task, then `tasks.md`, then
   `main.md`. Then `node __SKILL_DIR__/spec-tool.mjs --spec <folder> commit "spec: initial plan"` (local only, never push).
6. Do not execute any task. Do not spawn subagents.
7. Final message (terse, see Final message): `<n> tasks, <m> MRs`, then the resume line.

## Context checkpoints (cost)

Cost model (rates from cc-spend `docs/prompt-cache.md`, Opus 5.5; C = context now, F = context of a fresh session after
it reads main.md, tasks.md and one task file):

| Case | Go on in this session | Fresh session | Verdict |
| ---- | --------------------- | ------------- | ------- |
| Cache warm | 0.05·C per turn | 1.25·F (5m TTL) or 2·F (1h TTL) once, then 0.05·F per turn | Go on. At C=150k, F=40k a fresh session pays off only after about 9-15 turns. |
| Cache cold (break past the TTL) | 1.25·C or 2·C on the next prompt | 1.25·F or 2·F | Fresh session (`/clear` + resume line). |
| C ≥ 150k | each turn re-reads 150k+, auto-compact near | as above | Checkpoint, verify, stop, `/clear`. |
| Auto-compact | one summary pass over C, then a lossy summary | as above | About the same cost as `/clear`; `/clear` with a verified checkpoint is predictable. Do not rely on auto-compact. |

F measured 2026-11-25 on one setup: about 40k. Two past resume sessions read 32k and 54k after the task file. The first turn of the
last 38 sessions has a median of 38k (system prompt, tools, CLAUDE.md files). main.md + tasks.md + one task file add
about 10-13 KB (estimate: 3-4k tokens). With F = 54k a warm fresh session pays off only after about 14-22 turns, so the
verdict holds. Measure again when CLAUDE.md files or MCP servers change a lot.

`node __SKILL_DIR__/context-check.mjs` (`--self-test` checks it) asks cc-spend's advisor
(`cc-spend live --json --session $CLAUDE_CODE_SESSION_ID`, the same numbers as the statusline) for the context size,
the cache TTL and until when the cache is warm, and prints the advisor's tips as `advisor:` lines. Without cc-spend it
reads the transcript (the output ends `(transcript)`). Apply an `advisor:` tip only when it does not conflict with this
protocol: a checkpoint, not `/compact`. Thresholds:
checkpoint at 150k (`CONTEXT_AIM`, cc-spend `src/advisor.ts`), never later than window − 33k (`src/next-action.ts`);
a new task in the same session only at ≤ 100k (leaves about 50k for the task before the checkpoint). Exit 0 ok (new task
too), 3 stop before a new task (fresh session), 2 checkpoint now, 4 compacted since the last run (re-read the newest
checkpoint section, go on). Compaction = a new `compact_boundary` row in the transcript. Tokens, not %: cost follows tokens re-read.

Usage limits: exit 2 also when a 5h or 7d window is at 90 % or runs out within 20 min, or the month budget is at
95 % of its cap (`live --json` `limits` / `budget`; `SPEC_LIMIT_PCT`, `SPEC_BUDGET_PCT`). At the limit work stops
mid-step and the session context is lost, so checkpoint first. Each hit fires once (`--mark` records it), so the next
session is not sent back to checkpoint by the same limit.

A checkpoint stops the session: write it, `spec-tool.mjs verify T<nn>` until it prints `Resume verified`, run
`context-check.mjs --mark`, then stop. The user runs `/clear` (or opens a new session) and sends the resume line.
Baseline cost: main.md and tasks.md are read every turn, so the log lives in log.md and closed rows in tasks-done.md.

## Writing style of the spec files (caveman ultra)

Every md the spec writes (main.md Current state, context.md, tasks.md, tasks/, checkpoints/, notes/, decisions/, log.md) is
telegraphic: no articles, no filler, no full sentences, fragments and symbols (`→ ∴ & ≠ ≤`), one fact per line.
Example: `F3 (2026-11-25) cache TTL 5m ← transcript ephemeral_5m_input_tokens > 0`, not «We found that the cache…».
Never compressed, byte-exact: paths, commands with every flag, SHAs, ids, symbols, config keys, error text, numbers,
quoted user words. Never drop a condition, a negation or a unit: `not`, `only if`, `≤`, `k`, `$` stay. Instruction
steps stay numbered and runnable. The main.md protocol below is copied as is (not rewritten).

## Resume line (last line of every turn, always)

Every final message of every turn (planning, task, checkpoint, stop, blocked, waiting on the user) ends with the
exact output of `node __SKILL_DIR__/spec-tool.mjs --spec <spec dir> resume`, copied verbatim, never typed by hand:

`Follow <abs>/main.md: T<nn> <model>[, checkpoint <k>][ (waits on the user: GATE …)] (<abs>/tasks/T<nn>-<slug>.md)`

When open tasks exist but none can run (all `BLOCKED`, or their `Needs` wait on one): `Follow <abs>/main.md: no task can run (waits on the user: T<nn> <status>; …)`.

The user pastes it into the next session as is. It names main.md first, because main.md holds the protocol (DOING and
checkpoint check, model check, bookkeeping); the task path only saves the lookup. A fresh session that gets the line
still runs protocol step 1: if the named task is no longer the right one, step 1 wins. Every task file starts with
`Spec: <abs>/main.md` (written when it is created), so a task file opened alone still leads to the protocol.

## Tools (in this skill folder; `--help` lists every option)

- `context-check.mjs` (`--self-test`, `--mark`): context size, usage limits and checkpoint state (exit 0/2/3/4).
- `spec-tool.mjs repeats T<nn>` (`Repeats: on`): asks `cc-spend repeats` for the calls of this session since the task's
  `DOING` (`status` logs it) and appends script proposals to `automations/T<nn>.md`; prints one `Repeats:` line.
- `spec-tool.mjs` (`--self-test`): the spec folder (`new "words"`) and the bookkeeping edits of steps 5a-9.
  `next F|D|Q|R|V|X|A|U|T|P` (next free id), `add <Section> "text"`
  (context.md entry with the next id and date; `Read first`, `Rules`, `Repos and state` need `--id`), `state "text"` (main.md Current state), `log "text"` (log.md),
  `status T<nn> DONE "evidence"` (closed rows move to tasks-done.md), `task T<nn> "title" --needs … --before …`,
  `checkpoint T<nn> FILE|-` (next section of checkpoints/T<nn>.md; `-` reads stdin, no temp file), `show F3 D2 …`
  (only these context.md entries: the lazy load), `commit "msg"` (step 9 frozen-file check + commit),
  `verify T<nn>` (after a checkpoint: required lines, SHAs exist, paths exist, `Knowledge:` ids and notes/ files exist, repos and spec folder clean, tasks.md and
  main.md point at the checkpoint; exit 1 lists the gaps).
  A `|` in a title or evidence is written as `\|`. Spec commits run no git hooks (local bookkeeping).
  Use it instead of ad-hoc edit scripts. A repo may have its own query tools: read its CLAUDE.md «Tools» line first.

## Task file template

```
# T<nn> <title>
Spec: <absolute path>/main.md (read it first and follow its protocol)

## Goal
One bounded action.

## Context
Copied snapshot, only what this task needs: absolute repo path, branch, files, symbols, facts with evidence,
decisions that apply. Cite the source ids (F2, D1). No other history.

## Instructions
Numbered steps. Exact commands.

## Done evidence
Commands and the result that proves the task is done.

## Forbidden and avoid
Actions not allowed, known traps (cite V and X ids).

## Report back
What goes in the `tasks.md` Evidence cell. Which kinds of new fact to write to `context.md`.
```

Main goal: lowest total dollar spend, review and rework included. Work done by `sonnet` usually needs an `opus` review
that finds errors, so `opus` at medium effort (`/effort medium`) is the default for every task: planning, execution,
tests, git work (branches, commits, rebases, pushes), MR creation, gates. Recommend only `opus` or `sonnet`. Never
recommend `haiku`. Model per task (set in `tasks.md`):

| Model | Use for |
| ----- | ------- |
| `opus` | default: every task, git work and MR text included. Write `opus high` only for a task with unknown root cause or hard design |
| `sonnet` | only when the task file holds the exact final content (a verbatim diff or file text) and the done evidence is a command whose result proves it (for example a version bump with a gate run). Record the reason as a `D` id |

A model or effort change rewrites the prompt cache, so keep the Model the same across adjacent tasks.

## MR tracking

Default: one MR per repo for the whole spec. One MR does not mean one task: many tasks commit to the same work branch
and the MR is opened or updated by the task that finishes the repo's work. Plan more MRs in a repo only when the
changes are unrelated and too many for one review, when they must merge in a set order (schema before consumer), or
when a change is risky and must be reverted alone. Record that reason as a `D` id.

`main.md` has a section `MRs and merge order` (rewritten every turn). One row per open or planned MR: Order, Repo, MR (URL or `planned`), Branch, Tasks, Depends on, State (`planned`, `open`, `approved`, `merged`, `closed`). Order = the merge order: an MR comes after every MR it depends on (schema before consumer, API before UI, shared contract before both). A task that opens, updates or merges an MR updates this table in the same turn. Before any merge gate, check the MRs above it in the order are `merged`.

## main.md template

Copy the protocol below verbatim into every `main.md`, so the spec folder works without this skill.

```
# Spec: <goal>
Created <date>.

## Files
- tasks.md: status list of open tasks; tasks-done.md: closed rows (status lives only in these two)
- log.md: append-only log (not read each turn)
- context.md: full knowledge (facts, decisions, tried, avoid, risks)
- tasks/: one frozen file per task
- decisions/: one file per pending decision (analysis, options, final decision)
- checkpoints/: one file per task, one section per context checkpoint (newest section = resume point)
- notes/: research notes, opened by name only (from a checkpoint `Knowledge:` line)

## Protocol (every turn)
Do not spawn subagents. Run one task at a time.
1. Read this file and tasks.md (not log.md, not tasks-done.md). If a task is `DOING`: read the newest section of `checkpoints/T<nn>.md` (if any), check its
   done steps against the real state (files, SHAs, command results). Lazy load its `Knowledge:` line: run
   `spec-tool.mjs show <ids>` and open a notes/ file only when the next step needs it. Knowledge replaces the reading:
   do not re-read a file or re-run a search to learn what it already says; read a file again only to edit it, and only
   the range you edit. Then continue that task from the checkpoint's
   next step (no checkpoint: a session died mid-task, check the done evidence, then finish it). Else pick the first
   `TODO` task whose `Needs` are all `DONE` (a Need missing from tasks.md is in tasks-done.md, so `DONE`).
2. Open only that task file. If it lacks something, `spec-tool.mjs show <ids>` the context.md entries it needs (read
   context.md whole only when no id is known), and record that gap in step 6.
3. Model check. Compare the Model in tasks.md with the current session model (`opus` = medium effort). If they differ: write
   `Waiting on user: run T<nn> on <model>` in Current state. Ask the user to start a new session on that model and send
   the resume line (a fresh session re-reads less context than `/model` in a long session; use `/model` only when the
   session is short). Give a one-line reason, then stop. Trivial bookkeeping needs no switch.
4. Set the task to `DOING` in tasks.md before any work.
5. Do the task. Verify the done evidence yourself (diff, gate command, SHA). No evidence: keep `DOING` or set
   `BLOCKED <why>`. Context check: run `node __SKILL_DIR__/context-check.mjs` after every instruction step
   and before any big read, build or test run. Exit 2 (context or a usage limit) → checkpoint (step 5a). Exit 3 is fine inside a task. Exit 4 =
   the context was compacted: re-read Current state and the newest section of `checkpoints/T<nn>.md`, check it against
   the real state, go on. Cost: put long command output in a scratch file and read only the needed part; edit code in
   small `Edit` pieces, never re-send a whole function.
5a. Checkpoint (context too big or a usage limit near; this session stops, the task goes on after `/clear`):
   - Finish or undo the step in progress so the work tree is consistent; in each repo commit it as
     `wip(T<nn>): <step>` on the work branch (never push a WIP, never squash it later without the user).
   - Append a section `## Checkpoint <k> (<date>)` to `checkpoints/T<nn>.md` (one file per task; earlier sections are
     never edited) with these labeled lines: `Steps done:` (with evidence), `In progress:` (exact state),
     `Steps left:`, `Next command:`, `Files:` (absolute paths), `WIP SHAs:`, `Knowledge:` (one line per item: an id
     or a notes/ file + few words what it answers), plus traps learned. Only what a fresh context needs, no history.
   - Research only (nothing changed yet, only read, searched, learned): no WIP commit; `Files: none`, `WIP SHAs:
     none`. The knowledge is the work: before the section, write every finding a later step needs as `F`/`D`/`X`/`V`
     ids (path + symbol + what it does, exact signatures and values) and longer maps in `notes/T<nn>-<topic>.md`.
     Write also the questions still open and where to look next (`Steps left:`), and what was ruled out (`X`), so no
     file or search is read twice. `Next command:` = the next search to run or the first edit to make.
   - Save knowledge as in step 6 (context.md, then main.md Current state `Paused at T<nn> step <s>, checkpoint
     checkpoints/T<nn>.md § <k>` and one log.md line). tasks.md: status stays `DOING`, Evidence `checkpoint <k>: <steps done>`.
   - Rules has `Repeats: on` → run `spec-tool.mjs repeats T<nn>` (this session's calls).
   - Step 9 commit with message `T<nn> checkpoint <k>`.
   - Resume check: run `spec-tool.mjs verify T<nn>`. Then read only main.md, the task file and the newest checkpoint
     section as a fresh session would: if the next command or a needed fact is not there, add it to the checkpoint
     (a new section if a later one exists), commit, verify again. Repeat until `Resume verified` and nothing is missing.
   - Run `node __SKILL_DIR__/context-check.mjs --mark`, then stop. Final message: `Checkpoint <k> verified.
     /clear, then:` and the resume line.
6. Before the final message, update in this order (a kill between writes must not lose knowledge):
   - context.md: new facts, decisions, tried, avoid, risks (new ids, dated; amend with a dated line).
   - main.md: Current state; log.md: one line (append-only, not read each turn).
   - Rules has `Repeats: on` → run `spec-tool.mjs repeats T<nn>`; keep its `Repeats:` line for the final message.
   - tasks.md last: status and evidence of this task. `DONE` means everything above is saved. Move the rows that are
     `DONE`, `SKIPPED` or `SUPERSEDED` to tasks-done.md (same columns), so tasks.md holds only open work.
7. New work found (blocker, missed case): add new task files with the next ids and rows in tasks.md. Rewrite a task
   file only if its status is `TODO`. A task that is not `TODO` is never edited: fix forward with a new task and mark
   the old row `SUPERSEDED by T<nn>` or `BLOCKED`. If an amended fact changes pending tasks, rewrite those files.
8. Open point found (a choice, a ⚠ a task leaves, a conflict between sources). First investigate and resolve it
   yourself, in the same turn: read every source that can answer it (project files, data, details, standards the
   project already uses), apply the project rules (e.g. a source discrepancy is kept as ⚠ with both values, not
   chosen) and the recorded decisions, and pick the sensible default when one exists. Resolved this way → record it
   as a `D` id in context.md (evidence, why, rejected options) and in the work; it is not reported as open.
   Escalate only when what is left changes the system (the built result, its data or a gate) and no source, rule or
   sensible default settles it. Then in the same turn write `decisions/P<nn>-<slug>.md` (ids monotonic, never reused), in the user's language,
   caveman ultra, every value with its source, sections: Status, Found, Affects, Question, Evidence, Analysis done, To
   investigate, Options, Recommendation, Decision. Add `Q<nn> → decisions/P<nn>-<slug>.md` to context.md Open
   questions. Then check its impact:
   - No `TODO`/`DOING` task and no gate needs the answer: write `Affects: none`. Do not stop and do not reorder.
   - A pending task or gate needs the answer: find the first task whose instructions need it. Add an `opus` task
     «Investigate and decide P<nn>» (status `GATE decision P<nn>` when it needs the user's answer). Add it to the
     `Needs` of that task and of every later task that needs the answer. Rewrite only `TODO` task files; for others fix
     forward (step 7). Write the task ids in `Affects`.
   When the user decides: fill Decision (date, the user's quoted words), set the status to decided, add a `D` id in
   context.md, and add tasks for the resulting work.
9. History check and commit (local git repo of this folder, never push). Run `git status --porcelain`. A modified task
   file is a violation unless its row was `TODO` before this task run began: restore it with `git checkout -- <file>` and
   fix forward. Then `git add -A && git commit -m "T<nn> <status>"`.
10. Continue or stop. Continue with step 1 in the same turn only if the next task has the same Model as the current
   session, is not a `GATE`, its `Needs` are `DONE`, and the context check exits 0 (≤ 100k). Otherwise stop (exit 3:
   say `/clear` first). Final message: see Final message below. Models: only `opus` or `sonnet`, never `haiku`.

## Final message (every turn, terse)
The next session reads the spec files, not this message. Write only what the user must know or do:
- one line per task run this turn: `T<nn> <status>` + the proof in a few words (SHA, gate result);
- one line per thing that waits on the user (a GATE, an open decision that blocks a task, a model switch);
- `Repeats: on` and candidates found: the `Repeats:` line, then ask which to turn into scripts. Accepted → new
  `opus` task (step 7): script in the repo its line names (stdlib, inputs, stdout, exit code, self-test), named in the repo's
  CLAUDE.md «Tools» line or a new skill, so later tasks and specs call it instead of repeating the calls;
- an MR line only when an MR was opened or changed (URL);
- the resume line, last.
No recap, no file list, no explanation of the protocol, no "next steps" prose. Nothing to report: only the resume line.

Gates: merge, publish, deploy, force push, messages to people, production data. Run one only if context.md Rules quote
the user's explicit authorization. Otherwise set `GATE <what>` and ask. Merge only in the order of the MR table, and
only when every MR above it is `merged`.

## Current state (rewritten every turn)
Updated, Paused at, Next (task id + model), Waiting on user, Branches/SHAs.

## MRs and merge order (rewritten every turn)
| Order | Repo | MR | Branch | Tasks | Depends on | State |
|---|---|---|---|---|---|---|

## Resume line
Every turn ends with the output of `node __SKILL_DIR__/spec-tool.mjs --spec <this folder> resume`, verbatim:
Follow <absolute path>/main.md: T<nn> <model> (<absolute path>/tasks/T<nn>-<slug>.md)
```

## Quality checks before the final message

- Every request item maps to a task or is listed as out of scope in `context.md`.
- Every task row has Model, Needs and done evidence in its file. No "etc." or "as needed".
- Every Model cell is `opus` or `sonnet`. A `sonnet` task holds the exact final content and a `D` id with the reason. Same-Model tasks are adjacent.
- One MR per repo, unless a `D` id records why more. Every planned MR has a row in `MRs and merge order`, with its tasks and dependencies.
- Each task fits one session (about 50k tokens of growth); a bigger one is split.
- Every open choice is a `decisions/P<nn>-*.md` file. A decision a task needs has its decide task in that task's `Needs`.
- Each task file is self-contained: a session that reads only `main.md` and that file can do the task.
- Paths are absolute, SHAs and dates filled, no secrets.
- Repeats requested → context.md Rules has `Repeats: on («…»)` and `automations/repo.md` exists for each repo.
- Spec files are caveman ultra (see Writing style); exact literals intact. Prose follows the user's style rules (no em dash where forbidden).
