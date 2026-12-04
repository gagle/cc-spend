#!/usr/bin/env node
// cc-spend:managed v__CC_SPEND_VERSION__
// Context check for the /spec protocol: reads this session's transcript, prints the context size and the prompt
// cache state.
// Exit 0 = ok (go on, a new task too), 3 = too big to start a new task (stop, fresh session), 2 = checkpoint now
// (write it, verify it, stop, the user runs /clear), 4 = the context was compacted since the last run (re-read the
// newest checkpoint section, then go on).
// Limits: a 5h / 7d window at SPEC_LIMIT_PCT (90 %) or about to run out (≤ RUNOUT_MIN), or the month budget at
// SPEC_BUDGET_PCT (95 %) of its cap, also gives exit 2: at the limit work stops mid-step and the context is lost.
// Each hit fires once (key = window + its reset, or the month), kept in .state/limits.json by `--mark`, so the fresh
// session after the checkpoint is not sent back to checkpoint by the same limit.
// Per session state (<this folder>/.state/<session>.json): last tokens seen, the newest compaction marker and
// whether a checkpoint was saved in this cycle (`--mark` after writing it). A saved checkpoint turns exit 2 into
// 3 «checkpointed: stop». State files older than STATE_DAYS are removed.
// Compaction: Claude Code writes a `system` row with `subtype: "compact_boundary"` to the transcript; a new one
// since the last run = compacted. Without a readable transcript, a token drop of COMPACT_DROP counts instead.
//
// Cost model (cc-spend docs/prompt-cache.md, Opus 5.5): a warm turn re-reads the context at 0.05× input; a cold one
// rewrites it at 1.25× (5m TTL) or 2× (1h TTL); a fresh session writes only its own start (F) once.
//   Warm: going on costs 0.05·C per turn; a fresh session saves 0.05·(C−F) per turn for a one-time 1.25..2·F, so it
//   pays off only after ~(25..40)·F/(C−F) turns: at C=150k, F=40k about 9-15 turns. Hence: stay while warm.
//   Cold: the next prompt rewrites all of C. A fresh session rewrites only F. Hence: after a break past the TTL, /clear.
// Thresholds (the window comes from the model, docs: Claude Code model catalog; CLAUDE_CODE_AUTO_COMPACT_WINDOW wins):
//   CHECKPOINT_AT = auto-compact trigger (window − 33k, src/next-action.ts) − CHECKPOINT_ROOM: only the real
//                 compaction point stops a task; a long task on a 1M window goes on (967k trigger).
//   NEW_TASK_MAX  200k = cost break-even of a fresh session at a task boundary: ~28 turns per task × (C − F) ×
//                 cache read $0.2/MTok vs the cold start (F ≈ 20-40k written at $8/MTok + the code read again)
//                 ≈ $0.6-0.9. # ponytail: averages of the AAA pelican spec run, upgrade: per-spec turn counts.
// Source: `cc-spend live --json --session <id>` (the advisor the statusline uses: context, cache warm/TTL, tips);
// falls back to reading the transcript when cc-spend is missing or fails.
// Override: SPEC_CHECKPOINT_TOKENS, SPEC_NEW_TASK_TOKENS, SPEC_LIMIT_PCT, SPEC_BUDGET_PCT.
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import assert from "node:assert/strict";

const CHECKPOINT_AT = Number(process.env.SPEC_CHECKPOINT_TOKENS ?? 0); // 0 = from the window
const NEW_TASK_MAX = Number(process.env.SPEC_NEW_TASK_TOKENS ?? 200_000);
const CHECKPOINT_ROOM = 30_000; // turns to write and verify a checkpoint before the auto-compact trigger
const RUNOUT_FLOOR_PCT = 75; // a run-out projection counts only from here: early burn rates swing (one busy hour)
const LIMIT_PCT = Number(process.env.SPEC_LIMIT_PCT ?? 90);
const BUDGET_PCT = Number(process.env.SPEC_BUDGET_PCT ?? 95);
const RUNOUT_MIN = 20; // a checkpoint takes a few turns: start it before the window runs out
const COMPACT_DROP = 30_000; // fallback only: no transcript to read the compact_boundary row from
const STATE_DAYS = 7;
const TAIL_BYTES = 4 * 1024 * 1024; // the newest rows are all this reads of a long transcript

// state = { last, marked, boundary } of the previous run (or null); boundary = newest compact_boundary id seen
// (null: none found now, so the token drop decides)
export function step(state, tokens, mark, boundary = null) {
  const byMarker = boundary !== null && !!state && state.boundary !== undefined;
  const compacted = byMarker
    ? boundary !== state.boundary
    : !!state && tokens < state.last - COMPACT_DROP;
  const marked = mark || (!!state && state.marked && !compacted);
  return {
    state: { last: tokens, marked, boundary: boundary ?? state?.boundary ?? null },
    compacted,
    marked,
  };
}

// The newest compact_boundary row's uuid (or timestamp); null when the text holds none.
export function boundaryOf(jsonlText) {
  const lines = jsonlText.trimEnd().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes("compact_boundary")) continue;
    try {
      const row = JSON.parse(lines[i]);
      if (row?.type === "system" && row.subtype === "compact_boundary")
        return row.uuid ?? row.timestamp ?? null;
    } catch {
      /* a cut first line */
    }
  }
  return null;
}

// The last `bytes` of a file, from the first whole line.
export function tail(file, bytes = TAIL_BYTES) {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString("utf8");
    return start === 0 ? text : text.slice(text.indexOf("\n") + 1);
  } finally {
    closeSync(fd);
  }
}

// Removes state files of sessions not seen for STATE_DAYS.
export function prune(dir, nowMs = Date.now()) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (nowMs - statSync(file).mtimeMs > STATE_DAYS * 86_400_000) rmSync(file, { force: true });
  }
}

// The newest main-thread assistant row: context tokens, when, and the cache TTL its writes used.
export function contextOf(jsonlText) {
  const lines = jsonlText.trimEnd().split("\n");
  let found = null;
  let ttlMin = null;
  for (let i = lines.length - 1; i >= 0 && ttlMin === null; i--) {
    let row;
    try {
      row = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const u = row?.type === "assistant" && !row.isSidechain ? row.message?.usage : null;
    if (!u) continue;
    // size and time from the newest row; older rows only to find the TTL
    found ??= {
      tokens:
        (u.input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0),
      at: Date.parse(row.timestamp ?? "") || null,
      model: row.message?.model ?? null,
    };
    const c = u.cache_creation ?? {};
    ttlMin = c.ephemeral_1h_input_tokens > 0 ? 60 : c.ephemeral_5m_input_tokens > 0 ? 5 : null;
  }
  return found && { ...found, ttlMin: ttlMin ?? 5 }; // unknown TTL: 5m, the stricter one
}

// The model's window: [1m] suffix or a 1M-native model (Claude Code 2.1.331 catalog), else 200k; the
// auto-compact window setting caps it. Unknown model: > 200k seen means 1M (like cc-spend live-render).
export function windowOf(model, tokens = 0, env = process.env) {
  const native =
    /\[1m\]/i.test(model ?? "") ||
    /opus-(4-[7-9]|5)|fable|mythos|sonnet-5|haiku-5/.test(model ?? "") ||
    tokens > 200_000
      ? 1_000_000
      : 200_000;
  const cap = Number(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);
  return cap > 0 ? Math.min(native, cap) : native;
}

export function verdict(tokens, model = null) {
  const window = windowOf(model, tokens);
  const at = CHECKPOINT_AT > 0 ? CHECKPOINT_AT : window - 33_000 - CHECKPOINT_ROOM;
  const newTask = Math.min(NEW_TASK_MAX, at - 50_000);
  const status = tokens >= at ? "checkpoint" : tokens > newTask ? "new-session" : "ok";
  return {
    tokens,
    window,
    at,
    newTask,
    status,
    code: { ok: 0, "new-session": 3, checkpoint: 2 }[status],
  };
}

const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);

// Limits near their end, from `live --json` `limits` / `budget`: [{ key, text }]. A reading whose window already
// reset, or `stale`, says nothing about now.
// ponytail: month key = local calendar month, budget periods that roll over mid-month may fire a second time.
export function limitHits(limits, budget, nowMs) {
  const hits = [];
  for (const [name, w] of [
    ["5h", limits?.fiveHour],
    ["7d", limits?.sevenDay],
  ]) {
    if (!w || typeof w.usedPct !== "number" || w.verdict === "stale") continue;
    const resets = Date.parse(w.resetsAt ?? "") || null;
    if (resets !== null && resets <= nowMs) continue;
    const out = Date.parse(w.exhaustsAt ?? "") || null;
    const soon =
      out !== null && out - nowMs <= RUNOUT_MIN * 60_000 && (resets === null || out < resets);
    if (w.usedPct >= LIMIT_PCT || (soon && w.usedPct >= RUNOUT_FLOOR_PCT)) {
      hits.push({
        key: `${name}@${w.resetsAt ?? "?"}`,
        text: `${name} limit ${Math.round(w.usedPct)}%${out ? `, runs out ${hhmm(out)}` : ""}${resets ? `, resets ${hhmm(resets)}` : ""}`,
      });
    }
  }
  if (budget?.monthCap > 0 && budget.monthSpent >= (budget.monthCap * BUDGET_PCT) / 100) {
    const d = new Date(nowMs);
    hits.push({
      key: `month@${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      text: `month budget $${Math.round(budget.monthSpent)} of $${Math.round(budget.monthCap)}`,
    });
  }
  return hits;
}

// cc-spend's advisor for this session, as the same shape contextOf returns plus its tips; null when unavailable.
export function fromAdvisor(jsonText) {
  let root, s;
  try {
    root = JSON.parse(jsonText);
    s = root?.sessions?.[0];
  } catch {
    return null;
  }
  if (!s || typeof s.context !== "number") return null;
  return {
    tokens: s.context,
    model: s.model ?? null,
    at: s.cache?.warmUntil
      ? Date.parse(s.cache.warmUntil) - (s.cache.ttlSeconds ?? 300) * 1000
      : null,
    ttlMin: (s.cache?.ttlSeconds ?? 300) >= 3600 ? 60 : 5,
    warm: s.cache?.warm ?? null,
    tips: (s.tips ?? []).map((t) => t.act).filter(Boolean),
    limits: root.limits ?? null,
    budget: root.budget ?? null,
    source: "cc-spend",
  };
}

// `cc-spend init` writes the absolute path of its bin here and runs it with this Node: a bare `cc-spend` is
// `cc-spend.cmd` on Windows, which execFileSync cannot start without a shell.
const CC_SPEND_BIN = "__CC_SPEND_BIN__";
export function advisorCommand(bin = CC_SPEND_BIN) {
  return bin.startsWith("__") ? ["cc-spend", []] : [process.execPath, [bin]];
}

function advisor(id) {
  const [cmd, pre] = advisorCommand();
  try {
    return fromAdvisor(
      execFileSync(cmd, [...pre, "live", "--json", "--session", id], {
        encoding: "utf8",
        timeout: 5000,
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    return null;
  }
}

function transcript(id) {
  const root = join(homedir(), ".claude", "projects");
  if (!existsSync(root)) return null;
  for (const dir of readdirSync(root)) {
    const f = join(root, dir, `${id}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

if (process.argv.includes("--self-test")) {
  const row = (r, c, w, ttl = "5m", t = "2026-11-25T10:00:00.000Z") =>
    JSON.stringify({
      type: "assistant",
      timestamp: t,
      message: {
        usage: {
          input_tokens: r,
          cache_read_input_tokens: c,
          cache_creation_input_tokens: w,
          cache_creation: {
            ephemeral_1h_input_tokens: ttl === "1h" ? w : 0,
            ephemeral_5m_input_tokens: ttl === "5m" ? w : 0,
          },
        },
      },
    });
  const text = [
    row(1, 10, 500, "1h"),
    JSON.stringify({ type: "user" }),
    row(2, 120_000, 0, "5m", "2026-11-25T11:00:00.000Z"),
    "garbled",
  ].join("\n");
  const ctx = contextOf(text);
  assert.ok(ctx.tokens === 120_002, "newest assistant usage");
  assert.ok(ctx.at === Date.parse("2026-11-25T11:00:00.000Z"), "newest row time");
  assert.ok(ctx.ttlMin === 60, "TTL from the newest row that wrote cache");
  assert.ok(contextOf(row(1, 1, 0)).ttlMin === 5, "unknown TTL reads as 5m");
  assert.ok(contextOf('{"type":"user"}') === null, "no usage");
  const adv = fromAdvisor(
    JSON.stringify({
      sessions: [
        {
          context: 90_000,
          cache: { ttlSeconds: 3600, warm: true, warmUntil: "2026-11-25T11:00:00.000Z" },
          tips: [{ act: "run /clear" }],
        },
      ],
    }),
  );
  assert.ok(adv.tokens === 90_000 && adv.ttlMin === 60 && adv.warm === true, "advisor fields");
  assert.ok(
    adv.at === Date.parse("2026-11-25T10:00:00.000Z") && adv.tips[0] === "run /clear",
    "advisor time and tips",
  );
  assert.ok(
    fromAdvisor('{"sessions":[]}') === null && fromAdvisor("garbled") === null,
    "advisor unavailable",
  );
  const now = Date.parse("2026-11-25T10:00:00.000Z");
  const win = (usedPct, resetsAt = "2026-11-25T12:00:00.000Z", more = {}) => ({
    usedPct,
    resetsAt,
    exhaustsAt: null,
    verdict: "on-track",
    ...more,
  });
  assert.deepEqual(
    limitHits({ fiveHour: win(50), sevenDay: null }, null, now),
    [],
    "far from limits",
  );
  assert.ok(
    limitHits({ fiveHour: win(91) }, null, now)[0].key === "5h@2026-11-25T12:00:00.000Z",
    "5h at 90 %",
  );
  assert.ok(
    limitHits({ sevenDay: win(95) }, null, now)[0].text.startsWith("7d limit 95%"),
    "7d at 90 %",
  );
  assert.ok(
    limitHits(
      { fiveHour: win(80, undefined, { exhaustsAt: "2026-11-25T10:15:00.000Z" }) },
      null,
      now,
    ).length === 1,
    "runs out in 15 min",
  );
  assert.ok(
    limitHits(
      { fiveHour: win(61, undefined, { exhaustsAt: "2026-11-25T10:15:00.000Z" }) },
      null,
      now,
    ).length === 0,
    "run-out projection under 75 %: a burst, not a limit",
  );
  assert.ok(
    limitHits(
      { fiveHour: win(60, undefined, { exhaustsAt: "2026-11-25T11:00:00.000Z" }) },
      null,
      now,
    ).length === 0,
    "runs out in 1 h: not yet",
  );
  assert.ok(
    limitHits({ fiveHour: win(99, "2026-11-25T09:00:00.000Z") }, null, now).length === 0,
    "window reset",
  );
  assert.ok(
    limitHits({ fiveHour: win(99, undefined, { verdict: "stale" }) }, null, now).length === 0,
    "stale",
  );
  assert.ok(
    limitHits(null, { monthSpent: 96, monthCap: 100 }, now)[0].key === "month@2026-11",
    "month budget at 95 %",
  );
  assert.ok(limitHits(null, { monthSpent: 80, monthCap: 100 }, now).length === 0, "budget ok");
  const advL = fromAdvisor(
    JSON.stringify({ limits: { fiveHour: win(91) }, budget: null, sessions: [{ context: 1 }] }),
  );
  assert.ok(advL.limits.fiveHour.usedPct === 91 && advL.budget === null, "advisor limits");
  const op = "claude-opus-5-5";
  assert.ok(verdict(40_000, op).status === "ok", "ok");
  assert.ok(verdict(190_000, op).status === "ok", "next task still fits");
  assert.ok(verdict(250_000, op).status === "new-session", "new-session");
  assert.ok(verdict(500_000, op).status === "new-session", "1M: a task goes on far past 200k");
  assert.ok(verdict(940_000, op).status === "checkpoint", "1M: checkpoint before the 967k trigger");
  assert.ok(verdict(300_000).window === 1_000_000, "unknown model past 200k: 1M");
  const old = "claude-sonnet-4-5";
  assert.ok(verdict(90_000, old).status === "new-session", "200k: new task ≤ 87k");
  assert.ok(verdict(140_000, old).status === "checkpoint", "200k: checkpoint at 137k");
  assert.ok(windowOf("claude-sonnet-4-5[1m]") === 1_000_000, "[1m] suffix");
  assert.ok(
    windowOf(op, 0, { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "200000" }) === 200_000,
    "setting caps",
  );
  assert.ok(
    contextOf(
      JSON.stringify({ type: "assistant", message: { model: op, usage: { input_tokens: 1 } } }),
    ).model === op,
    "model from row",
  );
  assert.ok(advisorCommand("__X__")[0] === "cc-spend", "unstamped: cc-spend on PATH");
  assert.ok(
    advisorCommand("/p/bin/cc-spend.js")[0] === process.execPath,
    "stamped: this Node runs the bin",
  );
  const boundary = (uuid) =>
    JSON.stringify({ type: "system", subtype: "compact_boundary", uuid, timestamp: "t" });
  assert.ok(
    boundaryOf([boundary("b1"), row(1, 1, 0), boundary("b2"), row(1, 1, 0)].join("\n")) === "b2",
  );
  assert.ok(boundaryOf(text) === null, "no boundary");
  assert.ok(
    step({ last: 150_000, marked: true, boundary: "b1" }, 149_000, false, "b2").compacted,
    "new marker",
  );
  assert.ok(
    step({ last: 160_000, marked: true, boundary: "b1" }, 52_000, false, "b1").compacted === false,
    "same marker: a drop alone is not a compaction",
  );
  assert.ok(
    step({ last: 160_000, marked: false }, 52_000, false, "b1").compacted,
    "old state: token drop",
  );
  const tmp = join(dirname(fileURLToPath(import.meta.url)), ".state-self-test");
  mkdirSync(tmp, { recursive: true });
  const big = join(tmp, "t.jsonl");
  writeFileSync(big, `${"x".repeat(100)}\n${row(1, 2, 3)}\n`);
  assert.ok(tail(big, row(1, 2, 3).length + 10).startsWith("{"), "tail starts at a whole line");
  assert.ok(contextOf(tail(big, 4096)).tokens === 6, "tail of a short file is the file");
  prune(tmp, Date.now() + 8 * 86_400_000);
  assert.ok(!existsSync(big), "prune drops old state");
  rmSync(tmp, { recursive: true, force: true });
  assert.ok(step(null, 150_000, false).compacted === false, "first run");
  assert.ok(
    step({ last: 160_000, marked: true }, 52_000, false).compacted === true,
    "drop = compaction",
  );
  assert.ok(
    step({ last: 160_000, marked: true }, 52_000, false).marked === false,
    "compaction clears the mark",
  );
  assert.ok(
    step({ last: 150_000, marked: true }, 155_000, false).marked === true,
    "mark kept in the cycle",
  );
  console.log("self-test done");
  process.exit(0);
}

const id = process.env.CLAUDE_CODE_SESSION_ID;
const file = id ? transcript(id) : null;
const recent = file ? tail(file) : "";
let ctx = id ? advisor(id) : null;
if (ctx === null && file) {
  ctx = { ...contextOf(recent), source: "transcript" };
  if (ctx.tokens === undefined) ctx = null;
}
if (ctx === null) {
  console.log(
    "context unknown (no CLAUDE_CODE_SESSION_ID transcript): checkpoint after each task step instead",
  );
  process.exit(0);
}
const dir = join(dirname(fileURLToPath(import.meta.url)), ".state");
prune(dir);
const sf = join(dir, `${id}.json`);
let prev = null;
try {
  prev = JSON.parse(readFileSync(sf, "utf8"));
} catch {
  /* first run of this session */
}
const s = step(prev, ctx.tokens, process.argv.includes("--mark"), boundaryOf(recent));
mkdirSync(dir, { recursive: true });
writeFileSync(sf, JSON.stringify(s.state));
const lf = join(dir, "limits.json"); // limit hits already checkpointed, all sessions
let seen = [];
try {
  seen = JSON.parse(readFileSync(lf, "utf8"));
} catch {
  /* none yet */
}
const hits = limitHits(ctx.limits, ctx.budget, Date.now()).filter((h) => !seen.includes(h.key));
if (process.argv.includes("--mark") && hits.length > 0)
  writeFileSync(lf, JSON.stringify([...seen, ...hits.map((h) => h.key)].slice(-20)));
const v = verdict(ctx.tokens, ctx.model);
let { status, code } = v;
if (s.compacted)
  [status, code] = ["compacted: re-read the newest checkpoint section, then go on", 4];
else if (status === "checkpoint" && s.marked)
  [status, code] = ["checkpointed: stop, the user runs /clear and sends the resume line", 3];
else if (hits.length > 0 && !process.argv.includes("--mark"))
  [status, code] = [`limit: ${hits.map((h) => h.text).join("; ")}: checkpoint now, then stop`, 2];
const k = (n) => `${Math.round(n / 1000)}k`;
const untilMs = ctx.at ? ctx.at + ctx.ttlMin * 60_000 : null;
const warm = ctx.warm ?? (untilMs !== null && Date.now() < untilMs);
const until = untilMs ? new Date(untilMs).toTimeString().slice(0, 5) : "?";
console.log(
  `context ${k(v.tokens)} / ${k(v.window)} · checkpoint at ${k(v.at)} · new task ≤ ${k(v.newTask)} · cache ${ctx.ttlMin === 60 ? "1h" : "5m"} ${warm ? `warm until ${until}` : "cold: /clear + resume is cheaper"} · ${status} (${ctx.source})`,
);
for (const tip of ctx.tips ?? []) console.log(`advisor: ${tip}`);
process.exit(code);
