# Use cases

Operations, the calendar, and the statusline segments. The manual test plan
that exercises all of this: `adrs/2026-10-10-manual-test-plan.md`.

## `cc-spend init` (first run)

`init` and `statusline` refuse to run from an `npx` / `pnpm dlx` cache (the shim
and hooks would point at files that are cleared later) and ask for
`npm install -g @gllamas/cc-spend`. `-v` / `--version` prints the version.

1. Prints the resolved account.
2. Asks to install the statusline (Y → full shim + prompt gate hook, n → capture-only line).
3. Asks to install/update the `/spec` skill (`docs/spec-skill.md`).
4. Pro/Max: stops ("nothing else to configure").
5. Plan unknown: says to start one Claude Code session first.
6. Team/Enterprise (or unknown): if this or next month has no laboral days,
   offers Monday–Friday for both.
7. Team/Enterprise on a TTY: opens the calendar to adjust holidays and the cap.

## `cc-spend statusline`

Installs or upgrades `~/.claude/statusline.mjs` and merges `statusLine` into
`~/.claude/settings.json` with `refreshInterval: 30` (a user-set value on our
own block is kept; the 1 s value older versions switched to goes back to 30).
Also installs both managed hooks and a `subagentStatusLine` (agent-panel rows:
`Explore · find endpoints · 🤖 Sonnet 5.5 high · 41k (4%)`, a premium model
drawn orange; a user's own `subagentStatusLine` is kept). Every
`settings.json` write goes through a temp file and a rename. Idempotent; a
foreign script is backed up first. A managed `/spec` skill is brought up to date
with no prompt (a missing or foreign one is left as it is; `init` offers it).

## `cc-spend uninstall`

Removes the shim, puts back the previous `statusLine` value and the replaced
script, and leaves `accounts/` data alone.

## `cc-spend settings`

A grid editor for the statusline layout (`src/settings-tui.ts`). It lists the
parts numbered 1-13 (`PARTS` in `src/statusline-layout.ts`) and shows a dashed
grid: 4 rows (statusline lines) × 13 columns. Only arrows/Tab move (mouse
reporting is on while it is open, so the wheel does nothing); digits type a
part number into the cell (`1` then `2` → 12; a digit that would make no part
starts over); Backspace deletes a digit; `x`/Space clears the cell, `c` the
grid, `r` restores the default. A preview shows the result, or the first
error (bad number, part placed twice, empty grid). Enter saves a valid grid to
`~/.config/cc-spend/statusline.json` and exits; Esc/`q`/Ctrl+C exit
without saving. A part in no cell is hidden. The next render uses the file;
nothing to reinstall. Not a TTY → prints one frame.

## `cc-spend calendar`

Pro/Max/unknown plan: a plain notice, no border or title (plan name, what the statusline shows
instead), exit 0, the UI never loads. Team/Enterprise: the terminal calendar.
Non-TTY: one frame on stdout, then exit.

| Key                    | Action                                                                      |
| ---------------------- | --------------------------------------------------------------------------- |
| arrows                 | move one day / one week                                                     |
| `Tab` / `Shift-Tab`    | next / previous month (wraps)                                               |
| `[` `]` / `Shift-←/→`  | previous / next year with data                                              |
| `Space` / `Enter`      | toggle laboral on today or a future day; past days are locked               |
| `u`                    | redistribute $ across the past days of the month (today and later are live) |
| `c`                    | edit the local cap; refused with a note when Anthropic owns the cap         |
| `d`                    | day detail under the grid (top sessions, models, projects); follows arrows  |
| `q` / `Esc` / `Ctrl+C` | quit (`Esc` first closes an open day detail)                                |

Day cells: today is bold, underlined, cyan, labelled `today` with a `•` live
amount; past days are dim; laboral green, off gray; the cursor is inverse.
Day-edit rule: the edited past days must sum to what they summed to before —
redistribution never changes the month total.

Header: today vs today's max with pace label (off day → `$today (off day)`),
month vs cap with `cap: Anthropic` or `cap: local`, Day-1 max, real average,
"no laboral days left", and "Cache re-paid today".

## `cc-spend doctor`

One line per check (`src/doctor.ts`), `✔` ok, `⚠` warn, `✖` fail; exit 1 when
any check fails. Checks: Node ≥ 24, package version, `claude --version` (a
warn when missing), the shim's version vs the shipped one, `settings.json`
`statusLine` (a warn for the old 1 s `refreshInterval`), both managed hooks,
the subagent line, the `/spec` skill (ok when missing or the user's own; a warn when
the installed version differs from the shipped one), then per account each file's `schemaVersion` (garbled or
newer files fail), a dead `refresh.lock`, the age of the last usage reading
and `feed.json`, and the plan (tier, subscription status, trial end; a warn
when the subscription is not active) with the Claude Code version of the
newest session, and the prompt counts (a warn when a day of the last 7 with
10 or more main-session turns has 0 prompts: the transcript format changed and
`record` undercounts). Last: the transcript index's last pass and the bytes it left
behind (a warn when behind or never run). `--json` prints `{ ok, checks: [{ status, name, detail }] }`.

## `cc-spend report`

Where the $ went, visual by default: total and trend, $ per day, what it paid
for (new work, history re-reads, cache rebuilds) and a bar per row of `--by`;
`--session <id>` for one session's $ over time; see `docs/transcript-index.md`.
Periods (`PERIOD_FORMS`, `resolveRange` in `src/report.ts`): `today`, `yesterday`, `week`
(default), `month`, `<N>d` (1-366 rolling local days), `YYYY-MM`, `YYYY-MM-DD`, and
`YYYY-MM-DD..YYYY-MM-DD` (both ends included). A bad one exits 1 and lists them.

## `cc-spend live`

Full-screen view of every session active in the last 30 minutes, redrawn
each second: the advisor (scorecard against a lean session, what to do now
and why) or, with Tab, where the $ went bar by bar. `--once` prints one frame, `--json` the advisor's data per session; `--session <id>` shows only
that session (no active session with that id prefix → exit 1).
Read-only. See `docs/live.md`.

## `cc-spend bench`

`bench run <name> --label <l> --prompt <text>` runs the prompt headless (warm-ups, then `--runs`) from a
snapshot of the working copy and saves every metric (repeat `--prompt` for ordered steps, `--until "<cmd>"`
to repeat the last one until a command passes; the steps sum into the run); apply a change, run it again under another label;
`bench compare <name>` prints medians, Δ, tools, $ by skill, what changed and the verdict (`consumes
less`, `consumes more`, `no clear change`). `bench run <name> --label <new> --baseline <old>` repeats the
old label's prompt and flags (flags typed now win), then compares; exit 1 when the change consumes more.
`bench suite <name>` runs the shipped graded tasks (c1 small to c5 medium) on a shipped fixture repo with
hidden checks (`--arm spec` adds a `/spec` arm); `bench curve <name>` shows $ by task size per label.
See `docs/bench.md`.

## `cc-spend repeats`

`repeats [period]` lists the tool calls the model repeated (the same call, or a Bash command of the same shape)
with count, estimated $ and the inputs that change. Each one is a script to write. `--session <id>` (can be
repeated) and `--since <ISO>` scope it to one `/spec` task; `--project <path>` to one repo; `--json` for
`spec-tool.mjs repeats`. Read-only. See `docs/repeats.md`.

## `cc-spend record`

How you're doing: each habit against its target, last week and your start (the
7 days before record #1), with a trend, what to fix next and the week's focus.
Records (7 days by default) start and end by themselves in the background
refresher; this command only shows them. `--all` lists every
record, `--month` shows the habits month by month, `--days N` sets the next one's length, `--json` prints the data (notes go to stderr, so stdout
stays one JSON document). Running
it clears the statusline's `» record #N done …` note. See `docs/record.md`.

## `cc-spend insights`

What you could save per week, then each finding with a bar, its $, its trend
against last week (or your start), the fix, the evidence and why; `--rules`
explains every rule; `--week` and `--month` together are an error; under `--json` the
`--snooze` note goes to stderr; see `docs/coach.md`.

`--account <key>` (`report`, `insights`, `record`) must name a folder in `accounts/`
(`report` also takes `unattributed`); an unknown key exits 1 and lists the known ones.

## Hidden modes

| Mode                | Used by                                                           |
| ------------------- | ----------------------------------------------------------------- |
| `--statusline-line` | the current shim (prints the ANSI line)                           |
| `--statusline`      | shims from older versions and the capture-only line (prints JSON) |
| `--refresh <key>`   | the detached refresher (usage API, one index pass, `feed.json`)   |
| `--prompt-gate`     | the `UserPromptSubmit` hook (cold-cache prompt gate)              |
| `--model-switch`    | the `PreModelSwitch` hook (model-switch cost)                     |

## Statusline parts (default order)

Each is guarded on its own data; a missing field hides one part, and a line
with nothing to show is dropped. `renderStatusline` places the parts by the
layout from `statusline.json` (`loadLayout`, see `cc-spend settings`);
the default is every part but the next action and the limit warnings on one
line, in this order, and those two on a second line (`DEFAULT_LAYOUT`).
Claude Code cuts a line that does not fit with `…`; more lines is the fix.

1. `(🌿 branch)` when in a git repo (no repo name — Claude Code already shows the project).
2. Context bar (20 cells) + emoji + `%`.
3. Session cost `$X.XX`, then `· prompt $X.XX`: the prompt being processed,
   all its requests and subagents (`trackPrompt`: cost now − cost before its
   `prompt_id` was first seen).
4. `⏲` session duration, then `· api 40m`: time waiting for API responses
   (`cost.total_api_duration_ms`).
5. `🤖` model.
6. `💪` effort.
7. `🔥`/`❄` prompt-cache forecast, color fading with the TTL (see `docs/prompt-cache.md`).
8. Pro/Max: `⏱ 5h/7d` (hook, else the newer of cache and API; a stale API
   reading only when there is no hook snapshot; placeholder `—/5h —/7d`).
   Within one window (same reset) the higher % wins: a session's own lagging
   copy never lowers the shared snapshot, and a fresh API reading raises it.
   A dollar-metered window adds `($used/$limit)`; Opus and Sonnet weekly
   windows add `NN%/7d-opus`, `NN%/7d-sonnet` when the API sends them; a per-model
   weekly window in the API's `limits[]` (e.g. Fable) always adds `NN%/7d-fable`.
9. Pro/Max: both windows behind one icon, e.g.
   `⚠ 5h out ~5:22pm (1h13m) · 7d resets Tue 7pm (5d3h)`. Per window:
   `resets` at ≥ 90% (or when the API's `limits[]` severity is not "normal"),
   `full → <when>` at the limit (icon `⛔`, red), `out ~<when>` under that when
   the burn rate empties it before reset. `<when>` is a time today, weekday +
   time within a week, else a date.
10. Pro/Max: `🎫` usage credits.
11. Budget plans: `⚠ run: cc-spend init` before any laboral day exists;
    else `$today/$max (pct)` on laboral days (`(over)` when the max is 0),
    `$today` on off days.
12. Budget plans: `$month/$cap (pct)`, then `Nm old` while the ledger fetch fails.
13. `💳 pct` — Claude apps gateway spend limit, when present; `💳 63% $62.80/$100/mo`
    once Claude Code (v2.1.284+) sends the dollar amounts and period.
14. `» <action>` — the next action: what to do now (cache about to go cold,
    cold cache, deep context, a limit at risk), a record that closed unseen
    (`» record #2 done: 4/5 habits better · focus ✔ · cc-spend record`), or the
    week's top habit with its $, `▲ up on last week` when it grew
    (`docs/coach.md`); on its own line by default.
    `⬆ claude 2.1.320` shows left of it when npm has a newer Claude Code than the
    running one (the hook payload `version`); the refresher reads npm, never the render.

Before every part, not set in the layout: `⇄ <email>` for 10 minutes after a
`/login` (in any terminal) moved this session to another account (see "Account
switch" in `docs/architecture.md`).
