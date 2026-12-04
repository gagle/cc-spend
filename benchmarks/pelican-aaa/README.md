# AAA pelican benchmark: a big change, bare Claude Code vs `/spec`

The small pelican prompt (`benchmarks/pelican/`) fits one session, so `/spec` can only add cost there. This
benchmark asks for a change big enough to fill a context window: a multi-module Three.js game with custom shaders,
shadows, post-processing, a high-poly procedural pelican and bicycle, a world with 50,000 grass blades, audio, HUD,
quality presets, a README and a smoke test. The full prompt: [`prompt.txt`](prompt.txt).

Check (the run counts only if it passes): `index.html` loads its `main.js` module, at least 5 JS modules under the project `src` folder, and
`node --test` passes.

## Results

**Result: `/spec` cost 1.9× more ($12.14 vs $6.53) and took 1.8× longer (2904s vs 1596s). It kept every session
under 141k context, where the bare session reached 218k.** One run per arm, so the size of the run-to-run noise on
this task is not known.

| Arm  | Claude Code | Model    | Run | Cost   | Wall time | Sessions | Turns | Peak context | Compactions | Check |
| ---- | ----------- | -------- | --- | ------ | --------- | -------- | ----- | ------------ | ----------- | ----- |
| bare | 2.1.331     | Opus 5.5 | 1   | $6.53  | 1596s     | 1        | 76    | 218.5k       | 0           | pass  |
| spec | 2.1.331     | Opus 5.5 | 1   | $12.14 | 2904s     | 8        | 229   | 140.2k       | 0           | pass  |

Bare ran 2026-12-03, spec 2026-12-04 (after the 5h window reset), personal Pro account, $ = API-equivalent price of
the transcripts (not a bill). Full `bench compare`: [`compare.txt`](compare.txt) ([`compare.json`](compare.json)).

The spec arm, session by session (the plan made 8 tasks; a session goes on to the next task while its context is
≤ 100k):

| Step | Tasks                                             | Cost  | Time | Turns | Peak   |
| ---- | ------------------------------------------------- | ----- | ---- | ----- | ------ |
| 1    | plan (`/spec`)                                    | $0.79 | 196s | 12    | 48.1k  |
| 2    | T01 scaffold, renderer, quality, smoke test       | $0.59 | 106s | 16    | 42.6k  |
| 3    | T02 terrain, road, sky                            | $1.65 | 389s | 26    | 83.9k  |
| 4    | T03 water, grass, trees                           | $1.84 | 420s | 33    | 92.5k  |
| 5    | T04 bicycle                                       | $1.21 | 258s | 26    | 65.6k  |
| 6    | T05 pelican, IK, rim light (checkpoint, stopped)  | $1.76 | 472s | 16    | 89.5k  |
| 7    | T05 resumed, T06 ride/cameras/HUD/audio, T07 post | $3.58 | 944s | 82    | 140.2k |
| 8    | T08 README and final check                        | $0.72 | 119s | 18    | 57.8k  |

Each task's `DOING since` and `DONE` lines with evidence: [`spec/spec-folder/log.md`](spec/spec-folder/log.md).

## What it shows

- **Context stays bounded, cost does not fall.** Bare re-sent one growing context 76 times (7.5M tokens sent);
  `/spec` re-sent smaller contexts 229 times (13.7M). Each new session pays its cold start (first context about
  19k plus the task file), and the spec sessions checked their own work much more: 233 Bash calls vs 30, tool output
  355k vs 19.7k tokens (headless Chrome screenshots and a `tools/check.sh` after every task).
- **Compaction.** With Opus 5.5 at 1M context nothing compacted. On a 200k window Claude Code compacts at 167k
  (`src/next-action.ts`): the bare session (218.5k) would have compacted at least once; no spec session would have.
  This benchmark does not measure what a compaction costs in rework.
- **The usage-limit checkpoint cost a session.** In step 6 the context check saw the 5h window at 61 % with a burn
  rate that projected it to run out, and stopped T05 at 82k context (checkpoint 1 in
  `spec/spec-folder/checkpoints/T05.md`). Step 7 resumed from it; the window did not run out.
- **Unattended works.** All 8 tasks ran with no person in the loop, each step started from the previous resume line;
  the spec folder ([`spec/spec-folder/`](spec/spec-folder/)) is the real one, kept without its `.git`.

## The pages, 10 s each

Recorded with `benchmarks/pelican/record.mjs` (served over http, W held to ride, drag to rotate, wheel to zoom,
pedaling speed slider to its maximum).

| bare: 1 session, 76 turns, $6.53                             | `/spec`: 8 sessions, 229 turns, $12.14                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| ![bare Claude Code: AAA pelican on a bicycle](bare/bare.gif) | ![Claude Code with /spec: AAA pelican on a bicycle](spec/spec.gif) |
| [`bare/project/`](bare/project/), [mp4](bare/bare.mp4)       | [`spec/project/`](spec/project/), [mp4](spec/spec.mp4)             |

The bare project: 21 JS modules and 14 GLSL files under `src/`, 6 smoke tests pass. The spec project: 18 JS modules
and 10 GLSL files, 6 smoke tests pass. Both run at 60 FPS on the medium preset in headless Chrome.

## The two arms

Same setup as `benchmarks/pelican/` (empty repo, `--setting-sources project,local --strict-mcp-config`, Opus, the
spec arm adds only `/spec` with `--add-dir`). The spec arm runs as a person would, with no one in the loop: step 1
`/spec <prompt>`, then each step is a fresh session sent the resume line the previous one printed
(`bench run --next-prompt`), with `SPEC_AUTO=1` (no model-switch stop), until `spec-tool resume` says `Spec done` or
the spec waits on the user, up to 30 steps. The spec folder it writes is copied to `spec/spec-folder/`, the
project to `spec/project/`.

## Reproduce

```sh
benchmarks/pelican-aaa/run.sh 1            # both arms; or: run.sh 1 bare / run.sh 1 spec
cd "$(mktemp -d)" && npm i playwright     # once, outside the repo
node <repo>/benchmarks/pelican/record.mjs <repo>/benchmarks/pelican-aaa/bare/project/index.html bare
```

Run from a clean env (no proxy: `ANTHROPIC_BASE_URL` unset). Needs the `/spec` skill (`cc-spend init`), Google
Chrome and ffmpeg for the videos. Budget per step: $60 bare (one session), $20 spec.
