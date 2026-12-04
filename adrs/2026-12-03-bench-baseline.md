# 2026-12-03 - `bench --baseline`: repeat a saved run, compare, exit code

## Status

Accepted

## Context

`bench` (see `2026-11-26-bench.md`) needs the same prompt and flags typed again for every label. People who
tune a harness (skills, CLAUDE.md, hooks, MCP servers, env) re-measure many times; a mistyped flag makes the
labels not comparable, and a long multi-step command is hard to repeat.

## Decision

Each label saves its recipe: prompt texts, `--until`, `--max-steps`, `--runs`, `--warmup`, `--model`,
`--budget`, `--check`, `--env`, `--in-place`, claude args. `bench run <name> --label <new> --baseline <old>`
runs that recipe with the flags typed now on top (`--env` merges), then prints the comparison against
`<old>`. Exit 1 on `consumes more`, `not comparable` or no run counted; 0 otherwise. `BENCH_SCHEMA` stays 1:
the recipe is optional, and an older label cannot be a baseline (clear error).

## Options considered

| Option                             | Why not / why                                                        |
| ---------------------------------- | -------------------------------------------------------------------- |
| Keep prompt file paths, not texts  | a moved or edited file changes the baseline without notice           |
| Separate `bench baseline` command  | one more command; `run` already does the work                        |
| Exit 1 on `no clear change` too    | most harness edits are small; it would fail nearly every run         |
| Ship fixed baselines with cc-spend | cost depends on the user's repo, plan and model; theirs is the truth |

## Consequences

A harness change is one command away from a verdict, and a script or CI step can stop a change that costs
more. Label files grow by the prompt text.

## Verification

`src/bench.spec.ts` (`parseBenchArgs`, `withBaseline`, `recipeOf`), `src/bench-run.spec.ts`
(`runAgainstBaseline`), `src/cli.spec.ts`; manual U8.
