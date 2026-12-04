# 2026-11-25 - CLI and /spec review: strict flags, per-model windows, spec-tool fixes

## Status

Accepted

## Context

A review of the CLI and the shipped `/spec` skill against Claude Code 2.1.331 found, each reproduced:
`--json` mixed with plain notes (`insights --snooze`, `record --days`); unknown `--account` / `--session`
values exiting 0 with empty output; `--week --month` silently taking the last; no `doctor --json`; report
periods limited to `today | week | month | 30d | YYYY-MM`; the skill updated only by `init` and unchecked by
`doctor`. In `spec-tool.mjs`: `resume` said `Spec done` while tasks were `BLOCKED`; `verify` flagged `/clear`
as a path and `1000000` or UUID parts as SHAs; `commit` accepted a deleted frozen task file; `add` gave `F`
ids in `Request` and `Read first`; a `|` broke a row; spec commits ran the user's global git hooks (one
printed ~40 lines into the session per commit). `context-check.mjs` guessed compaction from a token drop,
while Claude Code writes a `compact_boundary` system row. `/api/oauth/usage` `limits[]` carries per-model
weekly windows (`scope.model.display_name`, e.g. Fable) that cc-spend dropped.

## Decision

- Strict CLI: unknown `--account` / `--session` exit 1 and list the known values; `--week` with `--month`
  is an error; notes go to stderr under `--json`; `doctor --json`; `--account` on `insights` and `record`.
- `report` periods add `yesterday`, `<N>d` (1-366), `YYYY-MM-DD`, `YYYY-MM-DD..YYYY-MM-DD`.
- `cc-spend statusline` updates a managed `/spec` skill silently; `doctor` warns on a stale one.
- `limits[]` per-model windows become `extraWindows` with `model: true` and always show (`NN%/7d-fable`).
- `spec-tool.mjs` / `context-check.mjs` fixes as in `docs/spec-skill.md`; spec commits use the folder's own
  hooks dir. `/spec` may plan on `fable` when the session already runs it; tasks stay `opus` / `sonnet`.

## Options considered

| Option                                            | Why not / why                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| `--no-verify` for spec commits                    | skips pre-commit only; post-commit hooks (the noisy one) still run      |
| keep warning-free lenient flags                   | scripts (the /spec context check) read wrong data with exit 0           |
| show every `limits[]` model window only in `live` | the weekly Fable limit is what a user hits first; it belongs next to 7d |

## Consequences

Scripts get one JSON document on stdout and a non-zero exit for a typo. Old shims are unaffected.
A managed skill no longer goes stale after an upgrade if the user runs `cc-spend statusline`.

## Verification

`src/cli.spec.ts`, `src/report.spec.ts`, `src/insights.spec.ts`, `src/record-store.spec.ts`,
`src/doctor.spec.ts`, `src/skill-install.spec.ts`, `src/anthropic-usage.spec.ts`,
`src/statusline-render.spec.ts`, the tools' `--self-test`; manual test plan section T.
