# repeats

`cc-spend repeats` finds the tool calls the model made again and again: the same call, or the same shape with other
paths, numbers or strings. Each group is a candidate for a deterministic script. A script runs without the model, so
the next run costs no tokens. Code: `src/repeats.ts`. The `/spec` opt-in that calls it: `docs/spec-skill.md`.

## Flags

`repeats [period] [--session <id>]… [--since <ISO>] [--project <path>] [--min <N>] [--json]`

- `period`: the same values as `report` (`resolveRange` in `src/report.ts`). Default `week`. With `--session` there is
  no day filter unless a period is given.
- `--session` can be repeated (id or id prefix, `sessionFiles` in `src/session-report.ts`). The subagent
  transcripts of the session are included.
- `--since`: only calls at or after this time (the `/spec` task start). `--project`: only calls whose `cwd` is in
  this folder. `--min`: the smallest count that is a repeat (default 2).

Without `--session`, it skips the transcripts last written before the first day of the period (file mtime). It does
not use the transcript index: the index keeps no tool input.

## How calls are grouped (`templateOf`)

- Bash: the command becomes a template. One regex pass, the first match wins: quoted strings → `<str>`, UUIDs →
  `<id>`, paths (one `/` at least) → `<path>`, hex words with a digit and a letter (7 to 40 characters) → `<sha>`,
  numbers → `<n>`. Spaces are collapsed.
- Every other tool (Read, Grep, Edit, MCP …): the exact input as JSON with sorted keys. A template of `Read <path>`
  would put every read in one group.
- A slot with only one value in its group is a constant, not an input: it is not listed.

## Sequences (`findSequences`)

A routine of several calls (read a file, then run a test, then grep) is one script too. Per transcript file, in
order, each call becomes its key (tool + template). Sequences of 2 to 4 keys are counted without overlap (an
occurrence starts after the previous one ends). A sequence of one key only is skipped: it is already a group. A
sequence seen `--min` times or more is kept, longest first, unless every one of its occurrences is inside an
occurrence of a longer kept sequence (maximal only). Sequences never cross files: the order between two sessions
means nothing. A sequence's `est.$` is the sum of its step calls' `est.$` in the counted occurrences.

## Cost estimate

Claude Code writes one transcript line per content block, and each line carries the usage of the whole response
(`Turn.key`). Each response is priced once (`priceTurn`). Its $ is split evenly among its `tool_use` blocks.
A call's `est.$` is its share plus its result cost (`resultUsd`). Groups are sorted by `est.$`, then by count.

Result cost (`resultCost`): the next response in the same file takes in the tool results. The tokens it pays for are
its context minus this response's context minus this response's output. They are priced at the next response's
model 5m cache-write rate (`cacheWriteRate`) and split among this response's calls by the length of each
`tool_result` content (the user line, matched by `tool_use_id`; no result found → equal split). Last response of a
file, no context growth, or an unpriced model → 0. Later responses read the result again from cache until a
compaction: that is not counted (ponytail: needs a compaction model), so `est.$` stays a lower bound.

## Output

Text: one line per group (count, `est.$`, tool, template), one indented line per input slot with up to 5 values
(each cut to 60 characters), at most 15 groups. Then «Repeated sequences»: one line per sequence (count, `est.$`,
steps joined by `→`, each template cut to 60 characters), at most 10. `--json`: `{ range, sessions, since,
project, min, calls, usd, groups[], sequences[] }`. Each group has `tool`, `template`, `count`, `variants` (distinct
exact inputs), `sessions`, `usd`, `resultUsd`, `slots[] { kind, values }` and `example`. Each sequence has
`steps[] { tool, template }`, `count` and `usd`.

## Tests

`src/repeats.spec.ts`: templates, call and result parsing, grouping and $ split, result cost, sequences, filters,
flags, file selection, text and JSON.
