# 2026-11-26 - /spec: checkpoint before a usage limit; research checkpoints load knowledge lazily

## Status

Accepted

## Context

`context-check.mjs` asked for a checkpoint only on context size (150k). A 5h or 7d window that runs out, or a
month budget at its cap, stops work mid-step: the session context is lost and the next session re-investigates.
`live --json` had the numbers only inside a tip text (`adviseNow` "limits"), and no budget at all, although
feed.json holds both (`limits.fiveHour`, `limits.sevenDay`, `budget`).

A checkpoint section had only change-shaped lines (`Steps done`, `Files`, `WIP SHAs`). A task that hit the
context limit while it only read and searched code had nothing to commit, so what it learned lived only in the
lost context. The resumed session read the same files again: the most expensive part of the first session,
paid twice. `context.md` holds the facts but the protocol read it whole.

## Decision

1. `live --json` adds top-level `limits` (`fiveHour`, `sevenDay`) and `budget` from feed.json (null without one).
2. `context-check.mjs` exits 2 (checkpoint now) when a 5h / 7d window is at `SPEC_LIMIT_PCT` (90 %) or runs out
   within 20 min, or `monthSpent` is at `SPEC_BUDGET_PCT` (95 %) of `monthCap`. A `stale` reading or one whose
   window already reset is ignored. Each hit fires once across sessions (`--mark` writes its key to
   `.state/limits.json`), so the session that resumes after the checkpoint is not sent back to checkpoint.
3. Every checkpoint section carries a `Knowledge:` index: ids in `context.md` and `notes/T<nn>-<topic>.md` files,
   each with a few words on what it answers. A research-only checkpoint (`Files: none`, `WIP SHAs: none`) writes
   every finding first: path + symbol + exact signatures and values, ruled-out paths as `X`, the next search or
   first edit as `Next command`.
4. Lazy load: `spec-tool.mjs show <ids>` prints only those `context.md` entries; protocol steps 1 and 2 use it
   instead of reading `context.md` whole, and open a notes file only when the next step needs it. A file whose
   facts are in `Knowledge` is read again only to edit it, and only that range.
5. `verify` checks that every `Knowledge:` id and notes file exists.

## Options considered

| Option                                            | Why not / why                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Rely on the advisor's `limits` tip text           | Text, not data; no budget; fires on `at-risk` hours before the end                   |
| Fire on `verdict === "at-risk"`                   | Can be hours early: a checkpoint ends the session, too costly as a warning           |
| Re-fire the limit hit in every session            | The fresh session at 92 % would checkpoint at once, in a loop                        |
| Research notes inside the checkpoint section      | The section is read whole on resume; notes grow, ids and files load only when needed |
| No research checkpoint (let auto-compact keep it) | Lossy summary, file contents dropped: the next session reads the code again          |

## Consequences

A limit costs one checkpoint (a few turns) instead of a lost context. The month key is the local calendar month
(`ponytail` comment on `limitHits`): a budget period that rolls over mid-month can fire twice. Old checkpoints without a
`Knowledge:` line still resume; `verify` asks for it only on a new section.

## Verification

`context-check.mjs --self-test`, `spec-tool.mjs --self-test`, `src/live-tui.spec.ts`; manual test plan T12-T14.
