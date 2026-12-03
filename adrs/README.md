# Architecture Decision Records

Decisions that shape cc-spend, one file each, named
`YYYY-MM-DD-short-title.md`. Copy [`template.md`](./template.md) to start one.

ADRs are **append-only**: once accepted, a record is not edited to match later
code. A changed decision gets a new ADR that supersedes the old one (set the old
one's status to `Superseded by …`). That is why `scripts/doc-drift.mjs` exempts
`adrs/` from the drift gate — the living description of the code is `docs/`.

| ADR                                                                                                              | Decision                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [2026-10-10-two-clock-day-model.md](./2026-10-10-two-clock-day-model.md)                                         | local days, UTC budget period                                                                                          |
| [2026-10-10-statusline-render-in-cli.md](./2026-10-10-statusline-render-in-cli.md)                               | in-process shim, rendering in tested TypeScript                                                                        |
| [2026-10-10-session-start-usage-refresh.md](./2026-10-10-session-start-usage-refresh.md)                         | token-free usage refresh, stale-while-revalidate                                                                       |
| [2026-10-10-prompt-cache-cost-prediction.md](./2026-10-10-prompt-cache-cost-prediction.md)                       | next-prompt cost from `prompt_cache`                                                                                   |
| [2026-10-10-terminal-only-ui.md](./2026-10-10-terminal-only-ui.md)                                               | no Ink, no browser picker, calendar gated by plan                                                                      |
| [2026-10-10-manual-test-plan.md](./2026-10-10-manual-test-plan.md)                                               | release manual test plan                                                                                               |
| [2026-10-10-statusline-layout-and-model-switch-cost.md](./2026-10-10-statusline-layout-and-model-switch-cost.md) | user-set layout, `settings` grid, switch-cost hook                                                                     |
| [2026-10-15-history-and-feed.md](./2026-10-15-history-and-feed.md)                                               | limit history, API-equivalent $, miss causes, `feed.json`                                                              |
| [2026-10-15-transcript-index.md](./2026-10-15-transcript-index.md)                                               | local transcript index, `report`, price self-check                                                                     |
| [2026-10-15-file-versions-and-downgrade-guard.md](./2026-10-15-file-versions-and-downgrade-guard.md)             | per-file `schemaVersion`, backups, newer files never rewritten                                                         |
| [2026-10-15-coach.md](./2026-10-15-coach.md)                                                                     | coach rules, `insights`, 💡 part, snooze                                                                               |
| [2026-10-15-review-fixes-and-usage-data.md](./2026-10-15-review-fixes-and-usage-data.md)                         | atomic settings writes, fixed refresh, API backoff, new usage fields, subagent line                                    |
| [2026-10-18-live-view-and-cli-gaps.md](./2026-10-18-live-view-and-cli-gaps.md)                                   | `live` meters, session burn-up, efficiency split, R7/R11/R12, typical peak, milestones, work-week runway               |
| [2026-10-18-pricing-window-and-unpriced-warning.md](./2026-10-18-pricing-window-and-unpriced-warning.md)         | 6-month pricing window, Opus 4.6 fast, Haiku 5.5 tier, unpriced-model warning                                          |
| [2026-10-18-exact-cost-formulas.md](./2026-10-18-exact-cost-formulas.md)                                         | cost formulas vs official docs: cached prefix, `$/req`, fast 6×, US 1.1×, tokenizer ratio                              |
| [2026-10-18-index-reprice-and-turn-metadata.md](./2026-10-18-index-reprice-and-turn-metadata.md)                 | index re-price on a price change; prompt $, API time, miss counts, attribution, API errors                             |
| [2026-10-23-account-switch-attribution.md](./2026-10-23-account-switch-attribution.md)                           | a `/login` moves running sessions: spend booked per login, `⇄` marker, index split by turn time                        |
| [2026-11-11-claude-code-cost-state.md](./2026-11-11-claude-code-cost-state.md)                                   | Claude Code's `cost-state`: exact per-model price check, $ the transcripts do not record                               |
| [2026-11-11-next-request-tail.md](./2026-11-11-next-request-tail.md)                                             | next request writes the last reply too; multi-request token totals summed                                              |
| [2026-11-12-rename-to-cc-spend.md](./2026-11-12-rename-to-cc-spend.md)                                           | rename to cc-spend; old config dir moved once, old shim upgraded in place                                              |
| [2026-11-12-scoped-npm-name.md](./2026-11-12-scoped-npm-name.md)                                                 | npm name `@gllamas/cc-spend`; command and config dir stay `cc-spend`                                                   |
| [2026-11-15-honest-user-agent.md](./2026-11-15-honest-user-agent.md)                                             | `cc-spend/<version>` user agent on every request; limit-reset grants removed                                           |
| [2026-11-12-record.md](./2026-11-12-record.md)                                                                   | `record`: automatic back-to-back periods vs a baseline, habit scores, focus, prompt counts                             |
| [2026-11-25-no-cache-ttl-prompt.md](./2026-11-25-no-cache-ttl-prompt.md)                                         | `init` no longer asks for a 1h prompt cache: Claude Code already picks it                                              |
| [2026-11-25-spec-skill.md](./2026-11-25-spec-skill.md)                                                           | ship the `/spec` skill; specs in `~/.claude/specs`, Node tools, no plugin                                              |
| [2026-11-25-cli-and-spec-review.md](./2026-11-25-cli-and-spec-review.md)                                         | strict CLI flags, more report periods, per-model weekly windows, spec-tool fixes                                       |
| [2026-11-26-spec-limit-and-research-checkpoints.md](./2026-11-26-spec-limit-and-research-checkpoints.md)         | /spec checkpoints before a 5h/7d limit or the month budget; research checkpoints index knowledge, `show` loads it      |
| [2026-11-26-bench.md](./2026-11-26-bench.md)                                                                     | `bench`: same prompt before/after a change, snapshot worktree, warm-ups, verdict on $                                  |
| [2026-11-28-repeats.md](./2026-11-28-repeats.md)                                                                 | `repeats`: repeated tool calls → script proposals; `/spec --repeats` collects them per task                            |
| [2026-11-28-repeats-sequences-and-result-cost.md](./2026-11-28-repeats-sequences-and-result-cost.md)             | `repeats`: repeated call sequences; `est.$` counts the next response taking in the tool result                         |
| [2026-11-28-repeats-repo-attribution.md](./2026-11-28-repeats-repo-attribution.md)                               | `repeats`: each call belongs to the repo it acts on (`cd`, `git -C`, file paths); `--project` and `/spec` lines use it |
| [2026-12-03-bench-baseline.md](./2026-12-03-bench-baseline.md)                                                   | `bench run --baseline`: repeat a label's saved recipe, compare, exit 1 when it costs more                              |
| [2026-12-03-bench-suite.md](./2026-12-03-bench-suite.md)                                                         | `bench suite`/`curve`: shipped fixture + graded cases c1-c5, hidden checks, `/spec` vs direct by task size             |
| [2026-12-03-bench-setup-guard.md](./2026-12-03-bench-setup-guard.md)                                             | bench: a label saved with another setup is refused, not replaced; session vars and tool state out of the fingerprint   |
| [2026-11-15-cache-what-ifs.md](./2026-11-15-cache-what-ifs.md)                                                   | rewrite above 200k in R5, tool waits in R4, R13 1h cache only where it pays, % of 7d per finding                       |
