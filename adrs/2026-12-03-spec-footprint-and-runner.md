# 2026-12-03 - /spec: smaller footprint, one-call bookkeeping, unattended runner

## Status

Accepted. Changes how the main.md protocol of `2026-11-25-spec-skill.md` reaches a spec folder; the protocol
rules stay.

## Context

The pelican benchmark (`benchmarks/pelican/`) showed `/spec` sending about 10× the context of a bare session on a
one-session task. The transcripts show where: `SKILL.md` was 28 KB (loaded by `/spec`, re-sent every planning
turn), the planner copied the 12 KB main.md template into main.md by hand (output tokens), each task session read
main.md, tasks.md and the task file in separate calls, ran 5 to 8 bookkeeping commands (`status`, `state`, `log`,
`commit`, `resume`) and one `context-check.mjs` call per instruction step. Each extra call is one more turn that
re-sends the whole context. The user also asked for the spec to run task after task with no person between turns.

## Decision

- `spec-tool.mjs new` writes main.md (protocol from `mainMd`, with `ST` / `CC` set to absolute commands),
  context.md sections, tasks.md header and log.md. `SKILL.md` drops the template, the cost tables and the file
  contracts the tool now enforces: 28 KB → about 6 KB. The protocol text: 12 KB → about 4 KB.
- `begin` (pick task, `DOING`, print task file + newest checkpoint) and `finish` (status, Current state, log,
  repeats when on, commit, resume line) replace the per-step bookkeeping calls.
- `context-check.mjs` is a prefix of a step's own Bash command (`CC; <cmd>`), not its own call. Prefix, not
  suffix: the command keeps its exit code; the check's verdict is a word in its output.
- `spec-tool.mjs run`: a fresh `claude -p "<resume line>" --model <task model>` per turn with `SPEC_AUTO=1`
  (the model check is skipped: the runner picked the model). Stops when done (0), when the next task waits on the
  user (3), when a turn adds no spec commit or claude fails (1), or after `--max` turns.
- `bench run --next-prompt "<cmd>"`: each repeated step's prompt is the command's stdout, so the benchmark sends
  the same resume line a person would.

## Options considered

| Option                                       | Why not / why                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| Keep the template in `SKILL.md`, shorten it  | the planner still reads and re-types it; the tool can write it for free       |
| A `SessionStart` hook to inject the protocol | edits the user's settings; a spec folder must work with any session           |
| Runner inside cc-spend (`cc-spend spec run`) | the skill folder must work without cc-spend's CLI; the tool is stdlib already |
| Run the context check once per task          | a long task can pass 150k between checks; as a prefix it costs no turn        |

## Consequences

- Specs created by an earlier skill keep their own main.md protocol and still work (the old commands remain).
- The runner needs a permission mode for headless sessions (`-- --permission-mode …`), chosen by the user.
