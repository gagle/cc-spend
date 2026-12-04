# 2026-12-03 - bench: a label saved with another setup is refused, not replaced

## Status

Accepted. Changes one point of `2026-12-03-bench-suite.md` (a label whose fingerprint or recipe differs
started again from zero).

## Context

The first paid suite lost 3 runs to `api_error`. The re-run to top them up started c1 and c2 from zero
and overwrote 5 paid runs: the fingerprint held `CLAUDE_PID` (new in every Claude Code session) and the
`~/.claude/skills` hash held `/spec` state files and a synced-skills timestamp, so the same setup looked
new. Silent replacement hides a real setup change too.

## Decision

- `SESSION_VARS` (now with `CLAUDE_PID`) moves to `src/bench.ts`: not handed to the child, not recorded,
  and left out by `fingerprintDiff`, so labels saved with it still match.
- `hashPath` skips dot entries and `manifest.json` inside folders.
- `bench suite`: a saved label whose fingerprint (`fingerprintDiff`) or recipe differs is an error that
  names the change and the file to delete; nothing runs and the saved runs stay.
- Reports show what ran: `bench compare` prints `ran: <label> on claude <version>, <models>` per label;
  `bench curve` prints a `claude <version> · models:` line and wall time per case.

## Options considered

| Option                           | Why not / why                                                           |
| -------------------------------- | ----------------------------------------------------------------------- |
| Replace the label (as before)    | loses paid runs on any noise in the fingerprint                         |
| Keep both under one label        | mixes two setups in one median                                          |
| Refuse, name the change (chosen) | the person picks: new `--label`, or delete the file to start over       |
| Hash only `SKILL.md` files       | misses scripts a skill runs; dot entries are state, the rest is content |

## Consequences

A real change in `~/.claude` between two suite runs now stops the second one with the change named. A
skill tool that keeps state in a non-dot file still changes the hash.
