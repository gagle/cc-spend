# 2026-12-04 - The /spec skill moves to its own branch

## Status

Accepted. The `/spec` skill and its ADRs live on the `feat/spec-skill` branch; this release ships without them.

## Context

Measured with `cc-spend bench`, `/spec` cost more than a direct prompt on every task tried so far: 4 to 5 times on
the suite's small and medium cases, 2.4 times on an open-ended page, 1.9 times on a multi-module game too big for a
200k context. The work on making it cheaper (session thresholds from the model's real window, tasks back to back,
text-only checks) is not measured yet. cc-spend's goal is to cut its users' cost; a shipped skill that raises it does
not serve that goal.

## Decision

- `feat/spec-skill` keeps everything as it was on `release/next`: `assets/skills/spec/`, the installer
  (`init`, `statusline`, `uninstall`, `doctor`), the `bench suite` `/spec` arm, `docs/spec-skill.md`, the spec ADRs,
  the test plan rows and the `benchmarks/` folder (pelican, AAA pelican, store).
- `release/next` removes them in one commit, so the branch can come back with a revert of that commit once a
  benchmark shows `/spec` saving money.
- Kept here because they serve any harness: `bench run --next-prompt`, a step's own model in a recipe, `repeats`,
  `live --json`.
- `bench suite` runs only the direct arm; its labels keep the `.direct` suffix, so saved labels still top up and
  compare.

## Consequences

- `init` no longer offers the skill; `uninstall` no longer removes a copy someone installed from `release/next`
  (no published version shipped it).
- ADRs that mention `/spec` next to other work (`2026-11-25-cli-and-spec-review.md`, the repeats and bench suite
  ADRs) stay as written.
