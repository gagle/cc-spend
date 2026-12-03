# 2026-12-03 - `bench suite` and `bench curve`: graded tasks on a shipped fixture

## Status

Accepted

## Context

`bench run` measures one task in the user's repo. Two questions need more: "from which task size does
`/spec` pay off?" and "did my harness change (CLAUDE.md, skills, hooks, MCP, env, model) help on small
and on medium work?". Both need the same tasks at several sizes, a correctness check per task, and a
start that is the same for every person, so baselines are cheap to make and compare. The first full run
showed that `/spec` refuses to plan on Sonnet and waits for an answer, which a headless run cannot give.

## Decision

cc-spend ships `assets/bench/`: a fixture repo (a to-do CLI, Node built-in tests, no dependencies), five
cases c1 (one command, one file) to c5 (five features, every file), and a hidden acceptance check per
case that runs after the fixture's own tests. `bench suite <name>` makes a fresh git repo of the fixture
and runs every case as bench `<name>.<case>` with label `<label>.<arm>`. Arm `direct` is the case prompt;
arm `spec` (opt-in, `--arm spec`) is `/spec <prompt>` on `--plan-model` (opus), then "run the next task"
steps on `--model` (sonnet) until `spec-tool resume` says done. A step may carry its own model
(`BenchStep.model`). Rounds are interleaved (every case and arm once, then again), a label with the same
fingerprint and recipe is topped up, and a round 1 with no counted run in a case and arm stops the suite.
`bench curve` prints $ by case per label, `/spec ÷ direct`, `label ÷ baseline`, turns, peak context, an
ASCII chart, `--json` and `--mermaid`.

## Options considered

| Option                                     | Why not / why                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| Cases on the user's own repo               | no shared start; checks cannot be written for an unknown repo             |
| Large tasks (a session's context fills up) | costly to run; people would not make baselines. Small and medium only     |
| Model-written tests as the check           | a model can write tests that pass; hidden checks test the asked behaviour |
| `/spec` arm on one model                   | the skill refuses to plan on Sonnet; the arm must run `/spec` as shipped  |
| All runs of one label, then the next       | cache and time of day drift between labels; interleaved rounds spread it  |

## Consequences

Anyone can run the same graded tasks and compare a harness change or `/spec` across task sizes for a few
dollars. The fixture tells nothing about large repos or work longer than one context window. The `/spec`
arm's task steps stay on `--model` even when the plan asks for another model.

## Verification

`src/bench.spec.ts`, `src/bench-curve.spec.ts`, `src/bench-run.spec.ts` (fake `claude`, real git, test
fixture), `src/cli.spec.ts`; each hidden check passes on a reference solution and fails on the base
fixture; manual U9, U10.
