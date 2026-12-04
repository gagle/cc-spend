# cc-spend

**Know what every Claude Code prompt costs, while you work. Then spend less.**

Claude Code bills by tokens, and you rarely see the bill per prompt. The habits
that waste money stay hidden: a long session that re-reads everything, a cache
that goes cold over a coffee break, a premium model on easy work. cc-spend
puts the $ in your statusline, tells you what to change, and checks every week
if it worked.

```sh
npm install -g @gllamas/cc-spend && cc-spend init
```

Needs Node 24+. Install it globally (`npx` is refused: Claude Code must point
at files that stay). `init` sets up the statusline and the `/spec` skill; on
Team/Enterprise it also
asks for your work days and cap. After that there is nothing to do: cc-spend
reads what Claude Code already writes. Each Claude account is tracked on its
own, under `~/.config/cc-spend/`.

`/spec <change request>` in Claude Code plans work too big for one context
window as small tasks in `~/.claude/specs/` and stops; every later session
goes on from its main.md after `/clear`, so long work does not re-read a huge
context on each turn. For a small change, prompt directly: measured, a plan
costs 2.6× there ([Measured](#measured-not-guessed)).

Add `--repeats` (`/spec --repeats <request>`) and after each task the spec
lists the tool calls the model repeated, as scripts to write: work a script
does costs no tokens the next time.

Zero runtime dependencies. No server, no analytics, no message text stored.

**One goal: lower your AI bill.** Every part of cc-spend exists to cut the
tokens and $ you spend: seeing the cost, the tips, the record, the bench and
the `/spec` skill all serve that goal.

## Pro / Max: your real limits, before you hit them

![cc-spend statusline on a Pro plan: session and prompt $, cache countdown, 5h and 7d limits, one tip](https://raw.githubusercontent.com/gagle/cc-spend/main/media/statusline-pro.png)

- The $ of this session and of the prompt you just sent.
- The prompt cache: when it goes cold, what the next request costs warm, and
  what it costs if you let it expire.
- Your real 5h and 7d limits, and when you will run out at this pace.
- One tip (`»`) with the $ it saves: the costliest habit, or what to do now.

## Team / Enterprise: a monthly budget, split over your work days

![cc-spend statusline on an Enterprise plan: today against the daily max, month against the cap](https://raw.githubusercontent.com/gagle/cc-spend/main/media/statusline-enterprise.png)

`$today/$max` and `$month/$cap`. cc-spend splits what is left of the cap
over the work days left, so a slow day gives you more tomorrow and a heavy
day gives you less. The cap comes from Anthropic when your org sets one.

## `cc-spend live`: every open session, and what to do now

![cc-spend live: sessions, $ per minute, habit scorecard, what to do now, cache, limits](https://raw.githubusercontent.com/gagle/cc-spend/main/media/live.png)

A full-screen view next to Claude Code. Each session's $, a scorecard of
your habits, the one thing to do now with the $ at stake, the cache
countdown, and your limits. `Tab` shows where the $ went, bar by bar.

## `cc-spend calendar`: work days, daily max, history

![cc-spend calendar: month grid with $ per day, today against the daily max](https://raw.githubusercontent.com/gagle/cc-spend/main/media/calendar.png)

For Team / Enterprise. Mark holidays and days off, and the daily max
re-splits. Look back at any day, open where its $ went (`d`), or correct it
(`u`).

## `cc-spend settings`: your statusline, your way

![cc-spend settings: pick parts by number, place them on a grid, live preview](https://raw.githubusercontent.com/gagle/cc-spend/main/media/settings.png)

Pick which parts show and in what order: type a part's number into the
grid, one grid row per statusline line, and watch the preview change.
`r` resets to the default, `Enter` saves.

## Spend less, and prove it

1. **See.** The statusline shows the cost as you work.
2. **Change.** `cc-spend insights` ranks what costs you the most, with the
   $ and the exact fix.
3. **Check.** `cc-spend record` scores your habits week by week against
   your own baseline.
4. **Automate.** `cc-spend repeats` lists the tool calls the model made
   again and again (same call, or same shape with other inputs), with their
   $. Turn each one into a script and the model stops paying for it.
5. **Prove.** `cc-spend bench run … --baseline base` runs a saved task
   again after a change and says if it consumes less.

`record` needs no start or stop. The first week starts by itself, and the 7
days before it become your start. It scores how you work, not how much: a
busy week does not look worse.

![cc-spend record: habits on target, trend vs last week, what to fix next, this week's focus](https://raw.githubusercontent.com/gagle/cc-spend/main/media/record.png)

Each week gets one focus (your costliest habit), and the advisor follows your
trend: a habit that got worse than last week moves to the top of `insights`
and of the statusline tip (`▲ up on last week`). `--all` lists every week,
`--month` shows month by month, `--days 14` changes the length.

## Measured, not guessed

The Claude Code docs give cost advice. cc-spend runs it and shows the bill.

> **Sonnet subagents: −54% subagent spend.** Docs: Sonnet "costs less than
> Opus". Measured: all 5 Sonnet runs cost less than the cheapest of 5 Opus runs.

> **Plan only big work: `/spec` on small and medium tasks costs 2.4× to 5.3×.**
> Docs: plan mode "adds overhead … If you could describe the diff in one
> sentence, skip the plan." Measured on 7 tasks, from one command to a
> 3D scene: the direct prompt was cheaper on every task, with the same checks
> passed.

| Docs say                                                         | We measured                                                                                  | Proven?                                  |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Sonnet costs less than Opus; subagents inherit the session model | Explore subagents on Sonnet: $0.45 → $0.21 per run (−54%); half the Opus price predicts −50% | **Yes**, 5 + 5 runs, no overlap          |
| Plan mode adds overhead on small, clear changes                  | `/spec` plan + task sessions: $0.86 → $2.23 (+158%), 19 → 39 turns                           | **Yes**, 3 + 3 runs, no overlap          |
| (same, 5 task sizes, fixture repo)                               | `/spec` ÷ direct: 4.2× to 5.3× on every size, the gap does not close (chart below)           | **Yes**, 2 + 2 runs per size, no overlap |
| (same, open-ended: pelican on a bicycle in Three.js)             | bare Claude Code $0.43 → bare + `/spec` $1.06 (+145%), 116s → 304s                           | **Yes**, 2 + 2 runs, no overlap          |
| Keep CLAUDE.md short: it loads into every session                | CLAUDE.md halved (4590 → 2313 bytes): −840 tokens at start, $ −43%                           | Not yet: the run-to-run spread is larger |
| (same subagent test, whole bill)                                 | $0.54 → $0.38 per run (−29%)                                                                 | Not yet: the main session's cost drifted |

So: force Sonnet on subagents
(`CLAUDE_CODE_SUBAGENT_MODEL=sonnet CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`), and
prompt small and medium work directly. `/spec` is for work too big for one context
window, where a fresh session per task stops each turn from re-reading the
whole history; that case is not measured yet.

### `/spec` or a direct prompt? Cost by task size

`cc-spend bench suite` runs 5 graded tasks (c1: one command in one file … c5:
five features in every file, with docs) on a shipped fixture repo, with a hidden
acceptance check per task. Median $ per run, 2 runs per point:

```mermaid
xychart-beta
  title "Median $ per run by task size (top: /spec, bottom: direct)"
  x-axis ["c1", "c2", "c3", "c4", "c5"]
  y-axis "$ per run" 0 --> 0.9
  line [0.66, 0.54, 0.74, 0.88, 0.87]
  line [0.14, 0.13, 0.15, 0.17, 0.21]
```

| Task size                          | Direct (Sonnet) | `/spec` (Opus plan, Sonnet tasks) | `/spec` ÷ direct | Wall time  |
| ---------------------------------- | --------------- | --------------------------------- | ---------------- | ---------- |
| c1 · 1 command, 1 file             | $0.14           | $0.66                             | 4.6×             | 12s → 73s  |
| c2 · 1 option, 3 files             | $0.13           | $0.54                             | 4.3×             | 17s → 98s  |
| c3 · 1 feature, 5 files + docs     | $0.15           | $0.74                             | 5.1×             | 25s → 133s |
| c4 · 2 features, 5 files + docs    | $0.17           | $0.88                             | 5.3×             | 34s → 132s |
| c5 · 5 features, every file + docs | $0.21           | $0.87                             | 4.2×             | 47s → 148s |

Every run of both arms passed the tests and the hidden check, on Claude Code
2.1.331. The plan step alone (Opus) costs more than the whole direct run. Run
your own curve on your harness for about $10:
`cc-spend bench suite mine --arm direct --arm spec`, then `cc-spend bench curve mine`.

### Pelican on a bicycle: bare Claude Code vs `/spec`

"Create an interactive 3D scene of a pelican riding a bicycle using Three.js in
a single HTML page, with controls to rotate, zoom, and adjust pedaling speed."
No user CLAUDE.md, settings, hooks, MCP servers or skills; the spec arm adds only
`/spec`. Opus 5.5, Claude Code 2.1.331, 2 runs each:

| bare: $0.43, 116s, 3 turns                                                                                                        | `/spec`: $1.06, 304s, 24.5 turns                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| ![bare Claude Code: pelican on a bicycle](https://raw.githubusercontent.com/gagle/cc-spend/main/benchmarks/pelican/bare/bare.gif) | ![Claude Code with /spec: pelican on a bicycle](https://raw.githubusercontent.com/gagle/cc-spend/main/benchmarks/pelican/spec/spec.gif) |

Both pages have the three asked controls. Per-run numbers, the pages, the
videos and the script to reproduce: [benchmarks/pelican](benchmarks/pelican/README.md).

**The big version** asks for a multi-module game (custom shaders, shadows,
post-processing, 50,000 grass blades, IK pedaling, audio, HUD): too much for one
200k context. `/spec` ran all 8 of its tasks with no person in the loop, each
fresh session sent the last resume line. One run each:

| bare: $6.53, 1596s, 1 session, peak 218.5k                                                                                                | `/spec`: $12.14, 2904s, 8 sessions, peak 140.2k                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| ![bare Claude Code: AAA pelican on a bicycle](https://raw.githubusercontent.com/gagle/cc-spend/main/benchmarks/pelican-aaa/bare/bare.gif) | ![Claude Code with /spec: AAA pelican on a bicycle](https://raw.githubusercontent.com/gagle/cc-spend/main/benchmarks/pelican-aaa/spec/spec.gif) |

`/spec` kept each session under the 167k auto-compact point of a 200k window,
but cost 1.9× more: more sessions, more turns, and each task checked its own
result in a headless browser. The real spec folder it wrote, per-session numbers
and both projects: [benchmarks/pelican-aaa](benchmarks/pelican-aaa/README.md).

### How it was tested

**The plan.** Take one cost tip from the Claude Code docs. Run the same task
twice: arm A without the tip, arm B with it. Change nothing else. Run each arm
3 to 5 times and compare the medians.

| Test            | Task given to Claude                                   | Arm A                | Arm B                                 | Runs       |
| --------------- | ------------------------------------------------------ | -------------------- | ------------------------------------- | ---------- |
| Subagents       | "Start three Explore subagents…" (read-only)           | subagents on Opus    | subagents forced to Sonnet            | 5 + 5      |
| `/spec`         | add `report --by weekday`: code, specs, docs (5 files) | one direct prompt    | `/spec` plan, then a session per task | 3 + 3      |
| `/spec` by size | 5 graded tasks on a to-do CLI fixture (c1-c5)          | one direct prompt    | `/spec` plan, then a session per task | 2 + 2 each |
| Pelican         | the Three.js prompt above, empty repo, no user config  | bare Claude Code     | bare + `/spec` only                   | 2 + 2      |
| Pelican AAA     | a multi-module Three.js game, empty repo, no config    | bare Claude Code     | bare + `/spec`, unattended            | 1 + 1      |
| CLAUDE.md       | "Which function decides the 5h percentage…"            | CLAUDE.md 4590 bytes | CLAUDE.md 2313 bytes                  | 3 + 3      |

**What was checked on every run.** A run is counted only when all of these are true:

1. It started from the same files: a fresh copy of the repo, reset before each run.
2. Claude finished with success, no permission was denied, and the transcript was found.
3. The work is correct: for `/spec`, lint, typecheck and all tests passed in every run of both arms.
4. The tip was really in effect: every subagent run made 3 or more Explore calls,
   and the Sonnet arm's bill shows Sonnet.
5. Only the tip differs: cc-spend records the Claude Code version, the env, the
   settings and the repo files of each arm and lists what differs between them.

A first warm-up run per arm fills the prompt cache and is not counted. The
setup was default Claude Code (no proxy), Opus as the main model (Sonnet for
the CLAUDE.md test), Claude Code 2.1.331, 2026-11-26 to 2026-12-02.

**"Proven"** means every run of one arm cost less than every run of the other.
**"Not yet"** means the runs overlap, so the gap could be chance.

**Not tested yet:** `/spec` on work too big for one session. The suite runs
arms in alternating order; the first three tests ran arm A first, then arm B. The full plan, the
runs that were thrown away and why, and the commands to reproduce:
[docs/bench.md](docs/bench.md#the-readme-benchmark-plan-and-checks).

### Measure your own harness

Changed a skill, CLAUDE.md, a hook, an MCP server or an env var? Find out if
it costs less, on your repo and your task:

```sh
# once: the baseline, on a real task
cc-spend bench run my-task --label base --prompt "<a real task>" --runs 5 \
  --check "pnpm test" -- --permission-mode bypassPermissions

# after each change: same prompt and flags, then the verdict
cc-spend bench run my-task --label try1 --baseline base
```

It prints every metric side by side ($, tokens, turns, tools, time) and one
verdict: `consumes less`, `no clear change` or `consumes more`. Exit code 1 on
`consumes more`, so a script or CI job can stop a change that costs more.

## What `insights` checks

Each finding comes with its $ over the last 7 days (`--month` for 30), the
evidence, why it costs and the fix. `--rules` prints this list in the
terminal and marks the rules found now. Findings under $0.50 are hidden;
`--snooze R1 7d` hides one for a week.

![cc-spend insights: what you could save per week, each finding with its bar, trend vs last week, fix, evidence and why](https://raw.githubusercontent.com/gagle/cc-spend/main/media/insights.png)

| ID  | Finding                      | Why it costs                                                                                                  | Fix                                                                                                                                                                     |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Subagents on a premium model | Subagents mostly search and read; a premium model bills the same tokens at 2-5x Sonnet.                       | CLAUDE_CODE_SUBAGENT_MODEL=sonnet CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1 (without FORCE, built-in agents such as Explore keep the main model), or model: in the agent file. |
| R2  | Fast mode                    | Fast mode bills every token at 2x the standard rate.                                                          | Turn fast mode off (/fast, setting fastMode=false).                                                                                                                     |
| R3  | High effort thinking         | Thinking bills as output, the most expensive token; high effort is enough for most tasks.                     | Use high effort by default (/effort, setting effortLevel=high).                                                                                                         |
| R4  | Prompt cache re-paid         | After a miss the whole context is written again at 1.25-2x the input rate instead of read at about 0.05-0.1x. | /compact before a break; run long commands in the background; keep the MCP servers and tools stable mid-session.                                                        |
| R5  | Deep context                 | Every turn, each tool call included, re-reads the whole context; the part above 200k is paid each time.       | Auto-compact before 200k (/autocompact 200k), or start fresh for a new task.                                                                                            |
| R6  | Outlier session              | One runaway session (a loop, a huge file, the wrong model) can cost more than a normal day.                   | cc-spend report week --by session, then report --session <id> to see what it did.                                                                                       |
| R7  | Unused MCP servers           | A server loads into every turn of every session, used or not.                                                 | Turn off servers a project does not use (/mcp) or remove them from .mcp.json.                                                                                           |
| R8  | Running out early            | At the limit work stops until the reset; the cost is time, not $.                                             | Slow down, or move routine work to a cheaper model.                                                                                                                     |
| R9  | Older model                  | The newer model is at least as good for the same or a lower price.                                            | Switch with /model, and update the default model in your settings.                                                                                                      |
| R10 | Most spend re-reads context  | Long sessions spend most of their $ re-reading history, not producing new work.                               | /compact at natural breaks, /clear between unrelated tasks.                                                                                                             |
| R11 | Context sent again and again | Context the model already had was sent again at write prices, often after a cold cache or a model switch.     | Avoid long mid-session breaks (/compact before one); do not switch models on a big context.                                                                             |
| R12 | Large instruction files      | They load into every turn; each extra 1k tokens is paid on every turn of every session.                       | Trim them; move rare detail into files read on demand.                                                                                                                  |
| R13 | Cache expires in breaks      | The default cache lives 5 min; a 5-60 min break re-writes the whole context, a 1h cache would have read it.   | Set "promptCacheTtl": "1h" in the project's .claude/settings.json (or ~/.claude/settings.json for all).                                                                 |

All $ are API-equivalent estimates from your local transcripts, not a bill.
On Pro/Max each $ also shows as points of the 7-day limit, once cc-spend has
measured the $ per 1%.

## Commands

```sh
cc-spend init         # first-run setup
cc-spend statusline   # install or update the statusline
cc-spend insights     # what to change to spend less, with $ and the fix
cc-spend record       # how you're doing: habits vs target, last week and your start (--all, --month, --days N)
cc-spend report       # where the $ went: trend, $ per day, bars by model, project, … (--by, --session <id>)
cc-spend live         # live view of every open session (Tab: details, q: quit)
cc-spend repeats      # tool calls the model repeated: candidates for scripts (--session, --project, --json)
cc-spend bench        # run a task before/after a change, compare (run --baseline <label>, compare)
cc-spend calendar     # work days, daily max, history (Team/Enterprise)
cc-spend settings     # choose and order the statusline parts
cc-spend doctor       # check Node, Claude Code, the statusline, hooks, the /spec skill, files (--json)
cc-spend uninstall    # remove it, restore your old statusline, remove the /spec skill
```

## Privacy

No server, no analytics. The only network calls go to Anthropic's read-only
endpoints that Claude Code already uses (`/api/oauth/usage`,
`/api/oauth/profile`), with your Claude Code login, from a background process.

cc-spend reads your Claude Code transcripts in `~/.claude/projects` on this
machine. It keeps only numbers and names: tokens, $, model, project folder,
branch, session id and name, times, hook runs, MCP server names, and per day
how many prompts, `/clear`, `/compact` and `/model` you used. It reads the
size of your CLAUDE.md and MEMORY.md files. **No message text is stored, and
nothing is sent anywhere.**
