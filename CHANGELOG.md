# Changelog

## [0.2.4](https://github.com/gagle/cc-spend/compare/v0.2.3...v0.2.4) (2026-12-22)


### Features

* **pricing:** support Opus 5.6 and Sonnet 5.6 ([fdf1b13](https://github.com/gagle/cc-spend/commit/fdf1b1343296bcb7d4b2ee48437e691c04167512))
* **pricing:** support Opus 5.6 and Sonnet 5.6 ([0db79e9](https://github.com/gagle/cc-spend/commit/0db79e9b9f8c029e47012edf0055b580c427fb42))

## [0.2.3](https://github.com/gagle/cc-spend/compare/v0.2.2...v0.2.3) (2026-12-12)


### Features

* **coach:** R5 keeps /autocompact on auto, /clear for a new task ([4c01934](https://github.com/gagle/cc-spend/commit/4c019349f45f3ab84294fdffbc8567ea55cb3e73))
* follow Claude Code 2.1.337's per-model auto-compact window ([a4093ac](https://github.com/gagle/cc-spend/commit/a4093ac53e6ef342c4add12f8cd51c8f14d82178))


### Bug Fixes

* **statusline:** auto-compact warning uses the real auto-compact window ([ceb9233](https://github.com/gagle/cc-spend/commit/ceb92337591d07d3d17a4add0e0ee8941f18a1a8))

## [0.2.2](https://github.com/gagle/cc-spend/compare/v0.2.1...v0.2.2) (2026-12-08)


### Bug Fixes

* **account:** trust the stored login over a stale ~/.claude.json oauthAccount ([8e961b3](https://github.com/gagle/cc-spend/commit/8e961b3cce7c41fd7d89b04d7c85ab8330361b8c))
* **account:** trust the stored login over a stale ~/.claude.json oauthAccount ([cc92baa](https://github.com/gagle/cc-spend/commit/cc92baa9c9254276352e743524b349ccd104bca4))

## [0.2.1](https://github.com/gagle/cc-spend/compare/v0.2.0...v0.2.1) (2026-12-04)


### Features

* **bench:** --baseline repeats a saved label's recipe, compares, exit 1 when it costs more ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **bench:** Claude Code version, models and wall time in reports; refuse a label saved with another setup ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **bench:** measure a change before keeping it: `bench run` and `bench compare` ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **bench:** multi-step runs: ordered prompts, --until, --next-prompt, a per-run scratch dir ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **bench:** suite of graded tasks on a shipped fixture repo, curve by task size ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **cli:** strict flags, more report periods, per-model weekly limits ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **init:** drop the 1h prompt cache question ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **live:** --json prints the advisor's data per session, --session filter ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **record:** --month shows habits month by month ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **repeats:** repeated tool calls and call sequences as script proposals, attributed to the repo they act on ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))


### Bug Fixes

* **bench:** name the terminal reason of a run that ended with an error ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **insights:** R1 needs CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1 ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))
* **statusline:** within one limit window the higher % wins ([d42d46a](https://github.com/gagle/cc-spend/commit/d42d46a3862a68d537dad61620133b940be39fc6))

## [0.2.0](https://github.com/gagle/cc-spend/compare/v0.1.0...v0.2.0) (2026-11-17)


### ⚠ BREAKING CHANGES

* **coach:** `report --chart` is gone; the chart is the default.

### Features

* **calendar:** drop title from Pro/Max notice ([076f0f9](https://github.com/gagle/cc-spend/commit/076f0f92224863c6f0533a499c42abc6b2b55008))
* **calendar:** plain Pro/Max notice, no border box ([1d2ede4](https://github.com/gagle/cc-spend/commit/1d2ede464bbefafd615f36b116d27a516f2e14e2))
* **coach:** cache what-ifs: deep rewrites in R5, tool waits in R4, R13 1h cache ([c917209](https://github.com/gagle/cc-spend/commit/c9172094f97fffd52db069703e417fd54baffabe))
* **coach:** visual "how you're doing" in record, report and insights; advisor follows your trend ([d953e5b](https://github.com/gagle/cc-spend/commit/d953e5baff2801d302eb26e6a5000a456893a8de))
* **coach:** visual how-you're-doing, trend-driven advisor; README rewrite ([188a7ea](https://github.com/gagle/cc-spend/commit/188a7ea13c2d7680242a43b36e6271c302f10c45))
* **doctor:** warn when a busy day counted 0 prompts ([f501da8](https://github.com/gagle/cc-spend/commit/f501da819dacf415f8c887f5247f72eef9ffa9d0))
* **record:** habits week by week against a baseline ([655410e](https://github.com/gagle/cc-spend/commit/655410e940f7c8941ffaeac9bc77dfd7753c64ab))
* **statusline:** auto-compact action, Claude Code update notice; R5 fix ([61f53f4](https://github.com/gagle/cc-spend/commit/61f53f4ed780c1719da1d0f444990387e941e2ab))


### Bug Fixes

* **statusline:** cold-soon action leaves the countdown and $ to the cache part ([696e965](https://github.com/gagle/cc-spend/commit/696e9654e208d85624f8878f7634ac37b92153a7))
* **storage:** stop unbounded growth of the config dir ([780c13f](https://github.com/gagle/cc-spend/commit/780c13f64edf52b241a9ab68e0c295f96000b4f8))
* **usage:** name cc-spend in the user agent; drop limit-reset grants ([065268d](https://github.com/gagle/cc-spend/commit/065268d849cf7e90e35d6a365d07fef57070662b))
