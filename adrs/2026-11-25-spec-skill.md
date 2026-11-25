# 2026-11-25 - Ship the /spec skill with cc-spend

## Status

Accepted

## Context

The `/spec` skill existed only on one machine (`~/.claude/skills/spec`). It planned into `~/Documents`, which can be
missing on Linux and is often redirected to OneDrive on Windows, and its bookkeeping tool needed `python3`, which
Windows often lacks. Its `context-check.mjs` already reads `cc-spend live --json`, so skill and CLI must ship the same
version.

## Decision

- The skill ships in the package (`assets/skills/spec/`); `cc-spend init` installs or updates it in
  `~/.claude/skills/spec`, with a content-hash marker like the statusline shim; `uninstall` removes it.
- Spec folders go to `~/.claude/specs/<date>-<slug>/`, `SPEC_HOME` overrides. `spec-tool.mjs new` creates the folder
  and prints its absolute path; the model never builds it.
- The tools are Node stdlib scripts (`spec-tool.mjs` replaces `spec-tool.py`).
- No Claude Code plugin for now.

## Options considered

| Option                     | Why not / why                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `~/Documents`              | missing `XDG_DOCUMENTS_DIR` on Linux, OneDrive sync and locks on Windows                  |
| `~/.claude/plans`          | Claude Code's plan mode owns it and `plansDirectory` can move it into the project         |
| `<repo>/.claude/specs`     | a spec can span several repos; the folder would need committing or ignoring               |
| `~/.config/cc-spend/specs` | works, but it is named after the tool, not after Claude workflows                         |
| ask the user at install    | the location changes nothing in what the skill builds; `SPEC_HOME` covers other wishes    |
| plugin                     | plugin skills get a namespace (`/cc-spend:spec`) and their own root path; not checked yet |

## Consequences

- One install gives both: visibility (CLI) and fewer, cheaper turns (skill).
- Install writes only the three shipped files, so a user's older `spec-tool.py` and the specs that call it keep
  working.
- Windows paths are covered by the e2e matrix, not by a manual run.

## Verification

`src/skill-install.spec.ts`, the `/spec skill` case in `e2e/cli.spec.ts` (ubuntu, macOS, Windows), manual test plan
row A12.
