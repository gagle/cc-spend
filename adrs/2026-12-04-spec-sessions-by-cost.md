# 2026-12-04 - /spec: tasks are units of work, sessions end by cost and the model's real window

## Status

Accepted. Changes the context thresholds of `2026-12-03-spec-footprint-and-runner.md` and the "stop after
planning" rule of `2026-11-25-spec-skill.md`.

## Context

The AAA pelican benchmark (`benchmarks/pelican-aaa/`) ran `/spec` at $12.14 against $6.53 bare. Split by price
(Opus 5.5): cache writes +$2.61, output +$1.84, cache reads +$1.16. Grouped from the 8 transcripts: 108 Bash calls
re-read code and spec files (217k chars), 29 screenshots were read as images (about 186k chars), 69 headless-browser
or `check.sh` runs (69k), 40 spec-tool calls (59k). The thresholds (new session past 100k, checkpoint at 150k)
were set for a 200k window; Opus 5.5 has a 1M window (auto-compact at 967k), so they bought nothing and forced 8 cold
starts, each followed by reading the code again.

## Decision

- `context-check.mjs` takes the window from the model (`windowOf`: `[1m]` suffix or a 1M-native model, capped by
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW`). `checkpoint` = 30k before the auto-compact trigger (window − 33k).
  `new-session` at a task boundary past 200k: the break-even of a cold start (start written at $8/MTok plus the code
  read again) against re-reading the larger context for about 28 turns at $0.2/MTok.
- A session runs tasks back to back; only a model change, `new-session`, a checkpoint, a gate or a usage limit
  stops it. An effort change does not.
- `/spec` goes on into the tasks after planning (warm cache, the code already read) unless `--plan-only` or the first
  task needs another model.
- `begin` prints context.md's Read first and the entries the task cites; the protocol forbids opening main.md,
  tasks.md, the task file or context.md again. The resume line names no task file.
- Checks are text; a screenshot only when a text check failed.
- A usage-limit run-out projection counts only from 75 % of the window (the AAA run checkpointed at 61 % on a burst
  and lost one session).
- The Model cell may carry an effort (`opus low`); `spec-tool.mjs run` passes it as `--effort`.

## Consequences

- Fewer sessions and re-reads on a 1M window; on a 200k window the old behaviour stays (new task ≤ 87k, checkpoint at
  137k).
- A long session re-reads a larger context each turn; `NEW_TASK_MAX` bounds that. The 200k figure comes from one
  benchmark's averages (`# ponytail` in `context-check.mjs`).
- A person who wants to review the plan first passes `--plan-only`.
- Measured in `benchmarks/store/` (pure code: microservices, web app, docker): bare, `/spec`, and `/spec --plan-only`
  with every task on Opus low effort.
