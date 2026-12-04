# Pelican benchmark: bare Claude Code vs `/spec`

One open-ended prompt, two arms, 2 runs each, measured with `cc-spend bench`:

> Create an interactive 3D scene of a pelican riding a bicycle using Three.js in a single HTML page, with
> controls to rotate, zoom, and adjust pedaling speed.

**Result: `/spec` cost 2.4× more ($1.06 vs $0.43 median) and took 2.6× longer (304s vs 116s), for a page
with the same three controls.** Proven: both spec runs cost more than both bare runs.

| Arm  | Claude Code | Model    | Run | Cost  | Wall time | Steps | Turns | Page works |
| ---- | ----------- | -------- | --- | ----- | --------- | ----- | ----- | ---------- |
| bare | 2.1.331     | Opus 5.5 | 1   | $0.48 | 118s      | 1     | 3     | yes        |
| bare | 2.1.331     | Opus 5.5 | 2   | $0.39 | 114s      | 1     | 3     | yes        |
| spec | 2.1.331     | Opus 5.5 | 1   | $0.97 | 298s      | 2     | 18    | yes        |
| spec | 2.1.331     | Opus 5.5 | 2   | $1.16 | 311s      | 3     | 31    | yes        |

Run 2026-12-03, personal Pro account, $ = API-equivalent price of the transcripts (not a bill). The full
`bench compare` output: [`compare.txt`](compare.txt) ([`compare.json`](compare.json)).

## Smaller skill (spec-v2, 2026-12-03)

The same arm again with the smaller `/spec` (SKILL.md 28 KB → 6 KB, main.md written by the tool, `begin` / `finish`
bookkeeping, each task step sent the resume line the last one printed: `--next-prompt`). Spec folder of the last run:
[`spec-v2/spec-folder/`](spec-v2/spec-folder/).

| Label   | Run | Cost  | Wall time | Steps | First context |
| ------- | --- | ----- | --------- | ----- | ------------- |
| spec    | 1   | $0.97 | 298s      | 2     | 30.0k         |
| spec    | 2   | $1.16 | 311s      | 3     | 30.0k         |
| spec-v2 | 1   | $1.59 | 341s      | 3     | 20.8k         |
| spec-v2 | 2   | $1.48 | 349s      | 4     | 21.6k         |

**Result: spec-v2 cost more ($1.53 vs $1.06 median), not less.** The first context fell by about 9k tokens (30.0k → 21.2k median), but both
runs planned 2 tasks (build, then check in a headless browser) instead of 1, and each extra task is one more cold
session. Run 2 also lost a step to a usage-limit checkpoint: the AAA benchmark ran at the same time and the 5h window
was projected to run out. The skill now says a task checks its own result and work that fits one session is one task;
that change is not measured yet. On a one-session task, a direct prompt stays cheaper either way.

## The pages, 10 s each

Each video: 2.5 s idle, drag to rotate, wheel to zoom in, pedal speed slider to its maximum.

spec-v2 page: [`spec-v2/index.html`](spec-v2/index.html), [mp4](spec-v2/spec-v2.mp4), [gif](spec-v2/spec-v2.gif).

| bare: 1 session, 3 turns, $0.39                                                | `/spec`: plan + task sessions, 31 turns, $1.16                 |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| ![bare Claude Code: pelican on a bicycle](bare/bare.gif)                       | ![Claude Code with /spec: pelican on a bicycle](spec/spec.gif) |
| [`bare/pelican-bicycle.html`](bare/pelican-bicycle.html), [mp4](bare/bare.mp4) | [`spec/index.html`](spec/index.html), [mp4](spec/spec.mp4)     |

The pages are the last run of each arm, byte for byte as the model wrote them.

## Where the extra cost goes

| Metric (median) | bare  | spec   |
| --------------- | ----- | ------ |
| Context sent    | 83.3k | 813.7k |
| Output tokens   | 13.8k | 21.9k  |
| Tool calls      | 3     | 27     |
| `/spec` skill $ | $0    | $0.31  |

Bare Claude wrote the page in one `Write` call. `/spec` investigates, writes a spec folder (main.md,
context.md, tasks.md, one file per task), then a new session per task reads it back: every extra turn
re-sends the context, which is why context sent grows almost 10×. On a task that fits one session, that
structure is pure overhead. `/spec` is meant for work too big for one context window.

## The two arms

|              | bare                                                                                                                                | spec                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Folder       | an empty git repo (one empty commit)                                                                                                | the same                                                                                                                                    |
| User config  | none: `--setting-sources project,local --strict-mcp-config` (no user CLAUDE.md, settings, hooks, plugins, MCP servers, user skills) | the same                                                                                                                                    |
| Skills       | Claude Code's built-in ones                                                                                                         | the same + only `/spec` (`--add-dir` a folder holding it)                                                                                   |
| Prompt       | the prompt above                                                                                                                    | step 1 `/spec <prompt>`; then each step a fresh session sent the resume line (spec: "run the next task") until `spec-tool resume` says done |
| Model        | `--model opus` (the default of this account)                                                                                        | the same for every step                                                                                                                     |
| Counted when | Claude ended with success, nothing denied, and `--check`: an `.html` file that loads Three.js                                       | the same                                                                                                                                    |

`claude --bare` was not used: it reads only an API key, never the OAuth login of a Pro/Max account.

## Reproduce

```sh
benchmarks/pelican/run.sh 2          # both arms, 2 runs each, then bench compare; copies each arm's last page here
SPEC_LABEL=spec-v2 benchmarks/pelican/run.sh 2 spec   # only the spec arm, under another label
cd "$(mktemp -d)" && npm i playwright   # once, outside the repo: Playwright is not a cc-spend dependency
node <repo>/benchmarks/pelican/record.mjs <repo>/benchmarks/pelican/bare/<page>.html bare
node <repo>/benchmarks/pelican/record.mjs <repo>/benchmarks/pelican/spec/<page>.html spec
```

Run from a clean env (no proxy: `ANTHROPIC_BASE_URL` unset). Needs the `/spec` skill (`cc-spend init`),
Google Chrome and ffmpeg for the videos.
