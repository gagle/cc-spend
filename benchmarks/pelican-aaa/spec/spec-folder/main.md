# Spec: Pelican bicycle Three.js game
Created 2026-12-04. ST = `node /Users/gabrielllamasllopis/.claude/skills/spec/spec-tool.mjs --spec /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/scratch/2026-12-04-pelican-bicycle-three-js-game` · CC = `node /Users/gabrielllamasllopis/.claude/skills/spec/context-check.mjs`

## Files
tasks.md open tasks (status lives only here + tasks-done.md) · context.md knowledge, ids F D Q R V X A U · tasks/ one frozen file per task · checkpoints/T<nn>.md newest section = resume point · notes/ long research, open by name · decisions/P<nn>-*.md open choices · log.md, tasks-done.md never read

## Protocol (every turn)
No subagents. One task at a time. Files are telegraphic: fragments, symbols, one fact per line; paths, commands, ids, numbers, quoted words byte-exact.
1. `ST begin`: sets the next task DOING, prints its file + newest checkpoint. Do not read tasks.md or the task file again. Exit 3 → final message = its output.
2. Checkpoint printed → check its Steps done against real state; `ST show <ids>` from its Knowledge line, open notes/ only when the next step needs it. Never re-read what Knowledge already says.
3. Model check: task Model ≠ session model (opus = medium effort) and $SPEC_AUTO unset → `ST finish T<nn> TODO "" --state "Waiting on user: run T<nn> on <model>"`, stop.
4. Do the task. Missing fact → `ST show <ids>` (context.md whole only when no id known). Prefix the Bash command of each step and of each big read/build/test with `CC; ` (no separate call; the command keeps its exit code). CC status `checkpoint` or `limit:` → 5a; `new-session` fine inside a task; `compacted` → re-read Current state + newest checkpoint, go on. Long output → scratch file, read only the needed part. Small Edits. Verify done evidence yourself; none → stay DOING or `BLOCKED <why>`.
5. Learned something a later task needs → `ST add Facts|Decisions|Tried|Avoid|"Risks and follow-ups" "text"` before finish.
5a. Checkpoint (CC status checkpoint/limit): finish/undo the step; commit each repo `wip(T<nn>): <step>` (never push). Research only: save findings as ids / notes/T<nn>-<topic>.md first. `ST checkpoint T<nn> - <<'EOF'` with lines Steps done:, In progress:, Steps left:, Next command:, Files:, WIP SHAs:, Knowledge: (ids, notes/ files; none allowed). `ST finish T<nn> DOING "checkpoint <k>: <done>" --state "Paused at T<nn> step <s>, checkpoint checkpoints/T<nn>.md § <k>"`. `ST verify T<nn>` until `Resume verified`. `CC --mark`. Final: `Checkpoint <k> verified. /clear, then:` + resume line.
6. Done: `ST finish T<nn> DONE "<evidence: SHA, gate result>" --state "<next, waits, branches/SHAs>"` (status, Current state, log, commit, resume line).
7. New work → `ST task T<nn> "title" --model opus --needs T<a>` + write its tasks/ file. A task file not TODO is frozen: fix forward (new task, old row `SUPERSEDED by T<nn>`).
8. Open choice → settle it from sources, rules, sensible default: `ST add Decisions`. Only when it changes the result/data/gate and nothing settles it: decisions/P<nn>-<slug>.md (Status, Found, Affects, Question, Evidence, Options, Recommendation, Decision) + `ST add "Open questions" "P<nn> …"`; a pending task needs it → opus task «Decide P<nn>» status `GATE decision P<nn>` in that task's Needs.
9. Next task same Model, not GATE, CC status ok → step 1. Else stop.
Gates (merge, publish, deploy, force push, messages to people, production data): only when context.md Rules quotes the user's authorization; else `GATE <what>`. MRs: one per repo unless a D id says why; table below; merge in its order.
Final message: one line per task `T<nn> <status> <proof>`, one per wait on the user, MR URL when changed, then the resume line last (finish/resume output, verbatim). No recap.

## Current state
Updated 2026-12-04. All T01–T08 DONE on feat/pelican-bicycle @ e9867ce, local only (no remote, R2); user review: real-GPU 60 fps check on medium (R1)

## MRs and merge order
| Order | Repo | MR | Branch | Tasks | Depends on | State |
|---|---|---|---|---|---|---|
| 1 | /Users/gabrielllamasllopis/.config/cc-spend/bench/pelican-aaa/work | none (no remote, F2, D1) | feat/pelican-bicycle | T01–T08 | — | not started |
