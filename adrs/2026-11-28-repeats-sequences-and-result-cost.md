# 2026-11-28 - Repeats: call sequences, and est.$ counts the tool result

## Status

Accepted. Builds on [2026-11-28-repeats.md](./2026-11-28-repeats.md), which left sequences for later and called
`est.$` a lower bound.

## Context

`cc-spend repeats` groups single tool calls. Much repeated work is a routine of several calls (read a file, run a
test, grep the log), and a script replaces the whole routine, not only one call. Also, `est.$` counted only the
response that made the call. The next response pays to take in the call's result, and a long result can cost more
than the call. The transcripts give real tokens for this: each response's context (`contextTokens`) and output,
and each user line's `tool_result` blocks with `tool_use_id` and content. This was checked on local transcripts on
2026-11-28 and on real data after the change (result cost found on real calls, sequences found across projects).

## Decision

- Sequences: per transcript file, in order, calls become keys (tool + template). Sequences of 2 to 4 keys are
  counted without overlap; a sequence of one key only is skipped (already a group). Kept: count ≥ `--min`, maximal
  only (dropped when every occurrence is inside an occurrence of a longer kept sequence). JSON `sequences[]`, text
  section «Repeated sequences» (at most 10), `/spec` automations line `- seq <n>× $<x> <step> → <step>`.
- Result cost: per response, the next response in the same file pays for its context minus this response's context
  minus this response's output, at the next model's 5m cache-write rate. Split among the response's calls by the
  length of each `tool_result` content. No next response, no growth or no price → 0. A group's `usd` = share +
  `resultUsd`; JSON keeps both.

## Options considered

| Option                                    | Why not / why                                                     |
| ----------------------------------------- | ----------------------------------------------------------------- |
| Sequences across files                    | The order between two sessions means nothing                      |
| Sequences longer than 4                   | Rare and noisy                                                    |
| Result tokens estimated as characters / 4 | The transcript has the real token growth                          |
| Count the result read again on each turn  | Needs a compaction model. Not counted, noted in `docs/repeats.md` |

## Consequences

`est.$` is higher and nearer to the real cost, still a lower bound (later cache reads of the result are not
counted). A routine shows as one candidate script. `findRepeats` now takes the lines of each file, not one stream.

## Verification

`src/repeats.spec.ts`, `spec-tool.mjs --self-test`, manual test plan V4-V5.
