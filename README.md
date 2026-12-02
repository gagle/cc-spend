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

`/spec <change request>` in Claude Code plans a change as small tasks in
`~/.claude/specs/` and stops; every later session goes on from its main.md
after `/clear`, so long work does not re-read a huge context on each turn.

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

`record` needs no start or stop. The first week starts by itself, and the 7
days before it become your start. It scores how you work, not how much: a
busy week does not look worse.

![cc-spend record: habits on target, trend vs last week, what to fix next, this week's focus](https://raw.githubusercontent.com/gagle/cc-spend/main/media/record.png)

Each week gets one focus (your costliest habit), and the advisor follows your
trend: a habit that got worse than last week moves to the top of `insights`
and of the statusline tip (`▲ up on last week`). `--all` lists every week,
`--month` shows month by month, `--days 14` changes the length.

## Measured, not guessed

Every number here comes from `cc-spend bench`: the same prompt, run 3 to 5
times per arm, each run in a fresh git worktree, default Claude Code (no
proxy), Claude Code 2.1.331, 2026-11-26 to 2026-12-02. A claim needs the
verdict `consumes less` (outside the run-to-run spread). No test has reached
it yet, so this section makes no savings claim. The results so far:

| Test                                                               | Model         | n   | Δ $ (median)          | Δ context sent | Verdict                         |
| ------------------------------------------------------------------ | ------------- | --- | --------------------- | -------------- | ------------------------------- |
| `/spec` (plan + task sessions) vs one direct prompt, 5-file change | Opus 5.5      | 3+3 | +158% ($0.86 → $2.23) | +135%          | costs more                      |
| R1: three Explore subagents forced to Sonnet                       | Opus 5.5 main | 5+5 | −29% (subagents −54%) | −12%           | no clear change (spread ±$0.11) |
| R12: CLAUDE.md cut from 4590 to 2313 bytes                         | Sonnet 5.5    | 3+3 | −43%                  | −1.7%          | no clear change (spread ±$0.02) |

- `/spec`: tests passed in every run of both arms. For a change this small,
  the plan step alone costs about as much as the whole direct run. Not tested
  yet: a change too large for one session.
- R1 and R12 point the right way, but the run-to-run spread is larger than
  the gain, so they stay unproven.

| Rule | Predicted                                      | Measured                                                |
| ---- | ---------------------------------------------- | ------------------------------------------------------- |
| R12  | −569 tokens first context (bytes ÷ 4)          | −840 tokens: markdown runs about 2.7 bytes per token    |
| R1   | −50% on subagent $ (Sonnet bills half of Opus) | −54% on subagent $; −29% total, 0.70 of the predicted $ |

Reproduce it (one bench folder per test, run from the repo; `--check` must
pass for a run to count):

```sh
cc-spend bench run spec-vs-direct --label direct --prompt "<request>" \
  --model opus --runs 3 --budget 6 --check "pnpm lint && pnpm typecheck && pnpm test" \
  -- --permission-mode bypassPermissions
cc-spend bench run spec-vs-direct --label spec --prompt "/spec <request>" \
  --prompt "Follow the main.md of the only spec folder under <scratch>: run the next task, then stop." \
  --until 'node <spec-tool.mjs> --spec "$(ls -d "$CC_SPEND_BENCH_SCRATCH"/*/ | head -1)" resume | grep -q "Spec done"' \
  --max-steps 12 --env SPEC_HOME=<scratch> \
  --model opus --runs 3 --budget 6 --check "pnpm lint && pnpm typecheck && pnpm test" \
  -- --permission-mode bypassPermissions
cc-spend bench compare spec-vs-direct direct spec
```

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
