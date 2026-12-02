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
- Not detected: a sequence of several calls that repeats. This is a possible upgrade (n-grams of templates).

## Cost estimate

Claude Code writes one transcript line per content block, and each line carries the usage of the whole response
(`Turn.key`). Each response is priced once (`priceTurn`). Its $ is split evenly among its `tool_use` blocks.
`est.$` of a group is the sum of the shares of its calls. Groups are sorted by `est.$`, then by count. This is an
estimate: the next response also pays to read the call's result.

## Output

Text: one line per group (count, `est.$`, tool, template), one indented line per input slot with up to 5 values
(each cut to 60 characters), at most 15 groups. `--json`: `{ range, sessions, since, project, min, calls, usd,
groups[] }`. Each group has `tool`, `template`, `count`, `variants` (distinct exact inputs), `sessions`, `usd`,
`slots[] { kind, values }` and `example`.

## Tests

`src/repeats.spec.ts`: templates, call parsing, grouping and $ split, filters, flags, file selection, text and JSON.
