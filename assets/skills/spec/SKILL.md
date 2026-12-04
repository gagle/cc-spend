---
name: spec
description: Start a new change. Investigate read-only, then create a spec folder in ~/.claude/specs or $SPEC_HOME (main.md, context.md, tasks.md, one frozen file per task) and print the resume line. Stops after planning. Work continues from main.md, not from this skill.
argument-hint: "[--repeats] <full change request text>"
disable-model-invocation: true
---

<!-- cc-spend:managed v__CC_SPEND_VERSION__ -->

# /spec

Plans a change as tasks a fresh session can run one at a time, then stops. `ST` = `node __SKILL_DIR__/spec-tool.mjs`
(`--help` lists every command; do not run it unless a command fails).

Argument is a path to an existing `main.md` → create nothing, follow its protocol.

Model: plan on `opus` or `fable` (fable only when the session already runs it). Other model → stop, ask the user to
switch (or reply "go on" for a small request). Tasks run on `opus` (default, medium effort; `opus high` only for an
unknown root cause or hard design) or `sonnet` (only when the task file holds the exact final content and a command
proves it; reason as a `D` id). Never `haiku`. Same-Model tasks adjacent: a model switch rewrites the prompt cache.

## Procedure

1. Investigate read-only until each task is one bounded action: repos (absolute path, branch, SHA), files and symbols
   each task touches, existing MRs, tooling quirks, the repo's CLAUDE.md «Tools». Reference artifacts by path or URL,
   never paste them. Redact secrets.
2. Open choices: pick the sensible default, record it as a `D` id. Ask only when a choice changes the task split and
   has no default (never when the user said "be autonomous"). A choice only the user can make → `decisions/P<nn>-*.md`
   (main.md step 8).
3. Split for cost. Each task fits one session (about 50k tokens of growth; a session checkpoints at 150k context).
   Merge tiny tasks (each task is a cold session start); checking a task's result is a step of that task, not a
   task of its own. Work that fits one session is one task. Task file ≤ 80 lines. One MR per repo unless a `D` id says
   why (unrelated changes, set merge order, risky revert); many tasks feed one MR.
4. `ST new "<3 to 6 words naming the outcome>"` → absolute folder with main.md (protocol, written by the tool),
   context.md (empty sections), tasks.md, log.md, `git init`. Never build the path by hand; never rewrite the protocol.
5. Write, all with `--spec <folder>`:
   - context.md: Request verbatim; Repos and state; Rules (allowed, forbidden, gates the user authorized with their
     quoted words); Facts `F` with evidence (`path` + symbol, or command + result), unverified ones `ASSUMED`;
     Decisions `D` (why, rejected options); Avoid `V`; Risks and follow-ups `R` (out of scope); Read first (key `D`/`V`
     ids, ≤ 10 lines). Use `ST add <Section> "text"` per entry or write the file once.
   - one file per task, `tasks/T<nn>-<slug>.md` (template below), with its row: `ST task T<nn> "title" --model opus
     --needs T<a>,T<b>` (prints the file name). Ids monotonic, never reused; order comes from Needs.
   - main.md: only fill `## Current state` (`ST state "Next T01 opus"`) and the MR table rows.
6. `ST --spec <folder> commit "spec: initial plan"`. Do not run any task. No subagents.
7. Final message: `<n> tasks, <m> MRs`, then the exact output of `ST --spec <folder> resume` as the last line.

Spec files are telegraphic: fragments and symbols (`→ ∴ & ≠ ≤`), one fact per line, e.g.
`F3 (2026-11-25) cache TTL 5m ← transcript ephemeral_5m_input_tokens > 0`. Byte-exact: paths, commands, SHAs, ids,
symbols, config keys, error text, numbers, quoted user words. Keep every `not`, `only if`, unit.

## Task file template

```
# T<nn> <title>
Spec: <abs folder>/main.md (follow its protocol)
## Goal
One bounded action.
## Context
Only what this task needs, copied: abs paths, branch, files, symbols, facts with evidence, decisions (cite F2, D1).
## Instructions
Numbered steps, exact commands.
## Done evidence
Command + result that proves it.
## Forbidden and avoid
Not allowed, known traps (cite V/X ids).
## Report back
Evidence cell content; which new facts to `ST add`.
```

## Folder

`tasks.md` open rows (Id, Task, Model, Needs, Status, Evidence, File; Status `TODO`, `DOING`, `BLOCKED <why>`,
`GATE <what>`; `DONE`/`SKIPPED`/`SUPERSEDED by T<nn>` rows move to `tasks-done.md`) · `context.md` (`Amended <date>:`
lines, never silent rewrites) · `tasks/` frozen once not `TODO` (`commit` refuses an edit) · `checkpoints/T<nn>.md`
one `## Checkpoint <k>` section per pause · `notes/` long research · `decisions/` · `automations/` (repeats) ·
`log.md` append-only · `.git` local, never pushed.

## Running it

A person sends the resume line to a fresh session (`/clear` first); main.md's protocol does the rest:
`ST begin` (task → DOING, prints its file and checkpoint), work with `node __SKILL_DIR__/context-check.mjs; ` before step commands (status
`checkpoint` at 150k context or a usage limit near → checkpoint), `ST finish` (status, state, log,
commit, resume line). `ST --spec <folder> run -- <claude args>` does the same unattended: one `claude -p
<resume line> --model <task model>` per turn until done, a gate, or a turn that changes nothing.

## Repeated operations (opt-in)

Argument starts with `--repeats`, or the user asks to capture repeated operations: add `Repeats: on («<user's
words>»)` to context.md Rules and run `ST --spec <folder> repeats --project <repo>` once per repo (last 30 days →
`automations/repo.md`); a candidate that would cut a task's turns becomes a task. `finish` then records each task's
repeated calls as script proposals in `automations/T<nn>.md`; the final message offers them, an accepted one becomes
an `opus` task that writes the script and names it in the repo's CLAUDE.md «Tools» line.

## Quality checks before the final message

- Every request item maps to a task or is out of scope (`R`) in context.md.
- Every task: Model, Needs, done evidence; no "etc." or "as needed"; self-contained (main.md + that file suffice).
- Paths absolute, SHAs and dates filled, no secrets. Prose follows the user's style rules.
