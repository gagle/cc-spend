#!/usr/bin/env node
// cc-spend:managed v__CC_SPEND_VERSION__
// Bookkeeping for a /spec folder (Node stdlib only). Replaces the hand-written edits of protocol steps 5a, 6, 7, 8, 9.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const HELP = `spec-tool.mjs [--spec DIR] <command>

  new "goal words"                     create <SPEC_HOME>/<date>-<slug>/ (git init), print its absolute path.
                                       SPEC_HOME defaults to ~/.claude/specs
  next ID_LETTER                       next free id: F D Q R V X A U (context.md), T (tasks), P (decisions)
  add SECTION "text" [--id X]          append «- <id> (<date>) text» to a context.md section (Facts, Decisions,
                                       Risks and follow-ups, Open questions, Tried, Avoid, Assumptions, Request);
                                       the id letter comes from the section. Other sections (Read first, Rules,
                                       Repos and state) need --id
  state "text"                         rewrite main.md Current state: «Updated <date>. text»
  log "text"                           append «<date> text» to log.md
  status T40 DONE "evidence"           set a tasks.md row; DONE / SKIPPED / SUPERSEDED rows move to tasks-done.md
  task T55 "title" --model opus --needs T40 [--before T43] [--status TODO]
                                       add a row (file tasks/T55-<slug>.md; write that file yourself)
  checkpoint T40 FILE|-                append FILE (- = stdin) as «## Checkpoint <k> (<date>)» to checkpoints/T40.md
  show F3 D2 …                         print only these context.md entries (lazy load: never read it whole)
  commit "message"                     step 9: refuse if a non-TODO task file changed, then git add -A + commit
  resume                               the exact last line of every turn: main.md, next task, model, task file
                                       (or the open tasks that wait, when none can run)
  verify T40                           after a checkpoint: can a fresh session resume from it? Exit 1 lists gaps
  repeats T40 [--session ID]           (Repeats: on) tool calls repeated since T40 went DOING in this session
                                       ($CLAUDE_CODE_SESSION_ID): append script proposals to automations/T40.md
  repeats --project DIR                (Repeats: on, planning) the repo's repeated calls of the last 30 days
                                       → automations/repo.md
  --self-test

DIR defaults to $SPEC_DIR, else the nearest folder upward from the cwd that holds main.md and tasks.md.
A «|» in a title or evidence is written as «\\|» so the table keeps its columns.
Commits in the spec folder run no git hooks and need no signing: the folder is local bookkeeping.`;

const LETTER = {
  Facts: "F",
  Decisions: "D",
  "Open questions": "Q",
  "Risks and follow-ups": "R",
  Avoid: "V",
  Tried: "X",
  Assumptions: "A",
  Request: "U",
};
const CLOSED = ["DONE", "SKIPPED", "SUPERSEDED"];
const CHECKPOINT_FIELDS = [
  "steps done",
  "in progress",
  "steps left",
  "next command",
  "files",
  "wip shas",
  "knowledge",
];
const ID_RE = /\b[FDQRVXAU]\d+\b/g;

class SpecError extends Error {}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const read = (file) => readFileSync(file, "utf8");
const rows = (file) => (existsSync(file) ? read(file).split("\n") : []);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slugify = (s, max) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);
const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
};
/** A table cell's text: a «|» would split the row. */
const cell = (text) => String(text).replace(/\\?\|/g, "\\|");
/** A tasks.md row's cells, trimmed, split on unescaped «|» only. */
const cellsOf = (line) =>
  line
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((c) => c.trim());
/** Commits in the spec folder: its own (empty) hooks dir instead of the user's global hooks, no signing
 * prompt, and an identity when the machine has none. The folder is local bookkeeping, never pushed. */
const specGit = (cwd, ...args) => {
  const id = git(cwd, "config", "user.email").ok
    ? []
    : ["-c", "user.name=spec", "-c", "user.email=spec@localhost"];
  return git(
    cwd,
    "-c",
    `core.hooksPath=${path.join(cwd, ".git", "hooks")}`,
    "-c",
    "commit.gpgsign=false",
    ...id,
    ...args,
  );
};

export function specHome() {
  return process.env.SPEC_HOME || path.join(homedir(), ".claude", "specs");
}

export function newSpec(home, words) {
  const slug = slugify(words, 60);
  if (!slug) throw new SpecError("new: give the goal in a few words");
  const base = path.join(path.resolve(home), `${today()}-${slug}`);
  let dir = base;
  for (let n = 2; existsSync(dir); n++) dir = `${base}-${n}`;
  mkdirSync(dir, { recursive: true });
  if (!git(dir, "init", "-q").ok) throw new SpecError(`git init failed in ${dir}`);
  return dir;
}

export { cellsOf };

export function findSpec(arg) {
  if (arg) return path.resolve(arg);
  if (process.env.SPEC_DIR) return path.resolve(process.env.SPEC_DIR);
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    if (existsSync(path.join(d, "main.md")) && existsSync(path.join(d, "tasks.md"))) return d;
    if (path.dirname(d) === d)
      throw new SpecError("no spec folder: pass --spec DIR or set SPEC_DIR");
  }
}

const maxNum = (nums) => nums.reduce((a, b) => Math.max(a, b), 0);

export function nextId(spec, letter) {
  if (letter === "T") {
    const text = ["tasks.md", "tasks-done.md"]
      .map((f) => path.join(spec, f))
      .filter(existsSync)
      .map(read)
      .join("");
    return `T${String(maxNum([...text.matchAll(/^\| T(\d+) \|/gm)].map((m) => Number(m[1]))) + 1).padStart(2, "0")}`;
  }
  if (letter === "P") {
    const dir = path.join(spec, "decisions");
    const names = existsSync(dir) ? readdirSync(dir) : [];
    const nums = names.flatMap((f) => {
      const m = /^P(\d+).*\.md$/.exec(f);
      return m ? [Number(m[1])] : [];
    });
    return `P${String(maxNum(nums) + 1).padStart(2, "0")}`;
  }
  const re = new RegExp(`^- ${letter}(\\d+)\\b`, "gm"); // entry lines only
  return `${letter}${maxNum([...read(path.join(spec, "context.md")).matchAll(re)].map((m) => Number(m[1]))) + 1}`;
}

export function add(spec, section, text, id) {
  if (!id && !LETTER[section]) {
    throw new SpecError(
      `«${section}» has no id letter: pass --id (e.g. --id D3) or use a section with ids`,
    );
  }
  const file = path.join(spec, "context.md");
  const c = read(file);
  const m = new RegExp(`^## ${escapeRe(section)}\\b.*$`, "m").exec(c);
  if (!m) throw new SpecError(`context.md has no section «## ${section}»`);
  let end = c.indexOf("\n## ", m.index + m[0].length);
  if (end < 0) end = c.length;
  const entry = id ?? nextId(spec, LETTER[section]);
  writeFileSync(
    file,
    `${c.slice(0, end).replace(/\n+$/, "")}\n- ${entry} (${today()}) ${text}\n${c.slice(end)}`,
  );
  return entry;
}

export function state(spec, text) {
  const file = path.join(spec, "main.md");
  const c = read(file);
  const m = /^## Current state.*\n/m.exec(c);
  if (!m) throw new SpecError("main.md has no «## Current state» section");
  const start = m.index + m[0].length;
  const end = c.indexOf("\n## ", start);
  writeFileSync(
    file,
    `${c.slice(0, start)}Updated ${today()}. ${text}\n${end < 0 ? "" : c.slice(end)}`,
  );
}

export function log(spec, text) {
  const file = path.join(spec, "log.md");
  if (!existsSync(file)) writeFileSync(file, "# Log (append-only)\n");
  appendFileSync(file, `${today()} ${text}\n`);
}

export function status(spec, tid, st, evidence) {
  const tasksFile = path.join(spec, "tasks.md");
  const doneFile = path.join(spec, "tasks-done.md");
  const lines = rows(tasksFile);
  const i = lines.findIndex((l) => l.startsWith(`| ${tid} |`));
  if (i < 0) throw new SpecError(`${tid} not in tasks.md`);
  const cells = cellsOf(lines[i]); // [Id, Task, Model, Needs, Status, Evidence, File]
  cells[4] = cell(st);
  if (evidence) cells[5] = cell(evidence);
  const row = `| ${cells.join(" | ")} |`;
  if (CLOSED.includes(st.split(/\s+/)[0])) {
    lines.splice(i, 1);
    if (!existsSync(doneFile)) {
      const header = lines.filter((l) => l.startsWith("| Id") || l.startsWith("|---")).slice(0, 2);
      writeFileSync(doneFile, `# Closed tasks\n\n${header.join("\n")}\n`);
    }
    appendFileSync(doneFile, `${row}\n`);
  } else {
    lines[i] = row;
  }
  writeFileSync(tasksFile, lines.join("\n"));
  // `repeats` reads the newest of these: when this task started in this session
  if (st.split(/\s+/)[0] === "DOING") log(spec, `${tid} DOING since ${new Date().toISOString()}`);
}

export function task(spec, tid, title, model, needs, before, st = "TODO") {
  const file = `tasks/${tid}-${slugify(title, 40)}.md`;
  const row = `| ${tid} | ${cell(title)} | ${cell(model)} | ${cell(needs || "-")} | ${cell(st)} | | ${file} |`;
  const lines = rows(path.join(spec, "tasks.md"));
  let at = before ? lines.findIndex((l) => l.startsWith(`| ${before} |`)) : -1;
  if (at < 0) at = lines.findLastIndex((l) => l.startsWith("|")) + 1;
  lines.splice(at, 0, row);
  writeFileSync(path.join(spec, "tasks.md"), lines.join("\n"));
  return file;
}

const countCheckpoints = (text) => [...text.matchAll(/^## Checkpoint \d+/gm)].length;

export function checkpoint(spec, tid, body) {
  const file = path.join(spec, "checkpoints", `${tid}.md`);
  mkdirSync(path.dirname(file), { recursive: true });
  const old = existsSync(file) ? read(file) : `# ${tid} checkpoints\n`;
  const k = countCheckpoints(old) + 1;
  writeFileSync(
    file,
    `${old.replace(/\n+$/, "")}\n\n## Checkpoint ${k} (${today()})\n\n${body.replace(/^\n+|\n+$/g, "")}\n`,
  );
  return k;
}

/** context.md entries by id: the «- <id> …» line plus its indented lines; missing ids listed in `missing`. */
export function show(spec, ids) {
  const lines = read(path.join(spec, "context.md")).split("\n");
  const out = [];
  const missing = [];
  for (const id of ids) {
    const i = lines.findIndex((l) => new RegExp(`^- ${escapeRe(id)}\\b`).test(l));
    if (i < 0) {
      missing.push(id);
      continue;
    }
    let j = i + 1;
    while (j < lines.length && /^\s+\S/.test(lines[j])) j++;
    out.push(...lines.slice(i, j));
  }
  return { text: out.join("\n"), missing };
}

/** A checkpoint field's text: its «Name:» line plus the lines up to the next «Name:» label. */
const fieldOf = (section, name) => {
  const lines = section.split("\n");
  const i = lines.findIndex((l) => l.toLowerCase().startsWith(`${name}:`));
  if (i < 0) return "";
  let j = i + 1;
  while (j < lines.length && !/^[A-Z][A-Za-z ]*:/.test(lines[j])) j++;
  return lines.slice(i, j).join("\n");
};

export function commit(spec, message) {
  const porcelain =
    spawnSync("git", ["status", "--porcelain"], { cwd: spec, encoding: "utf8" }).stdout ?? "";
  const todo = new Set(
    rows(path.join(spec, "tasks.md"))
      .filter((l) => /^\| T\d+ \|/.test(l))
      .map(cellsOf)
      .filter((c) => c[4] === "TODO")
      .map((c) => c[0]),
  );
  // Modified, deleted, renamed or retyped tracked task files (new ones, «??» / «A», are fine).
  const bad = porcelain
    .split("\n")
    .filter((l) => /[MDRT]/.test(l.slice(0, 2)))
    .map((l) => l.slice(3).split(" -> ")[0])
    .filter((f) => f.startsWith("tasks/"))
    .filter((f) => ![...todo].some((t) => f.startsWith(`tasks/${t}-`)));
  if (bad.length > 0) {
    throw new SpecError(
      `frozen task files changed (restore with git checkout -- <file>, fix forward): ${bad.join(", ")}`,
    );
  }
  for (const args of [
    ["add", "-A"],
    ["commit", "-qm", message],
  ]) {
    const r = specGit(spec, ...args);
    if (!r.ok) throw new SpecError(`git ${args[0]} failed: ${r.err || r.out}`);
  }
  return git(spec, "log", "--oneline", "-1").out;
}

/** The line a fresh session needs: main.md, the task to run (DOING first, else the first TODO/GATE whose Needs are
 * closed), its model and file. Absolute paths. */
// `cc-spend init` writes the absolute path of its bin here (see context-check.mjs).
const CC_SPEND_BIN = "__CC_SPEND_BIN__";
const ccSpend = (args) => {
  const [cmd, pre] = CC_SPEND_BIN.startsWith("__")
    ? ["cc-spend", []]
    : [process.execPath, [CC_SPEND_BIN]];
  return execFileSync(cmd, [...pre, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
};

/** The newest `T40 DOING since <ISO>` of log.md, or null. */
export function doingSince(spec, tid) {
  const re = new RegExp(`\\b${escapeRe(tid)} DOING since (\\S+)`);
  const found = rows(path.join(spec, "log.md"))
    .map((l) => re.exec(l)?.[1])
    .filter(Boolean);
  return found.at(-1) ?? null;
}

const code = (t) => (t.includes("`") ? `\`\` ${t} \`\`` : `\`${t}\``);
const usd = (n) => `$${n.toFixed(2)}`;
const groupsUsd = (report) => report.groups.reduce((n, g) => n + g.usd, 0);

/** One automations/*.md section from `cc-spend repeats --json`: one line per repeated call, a script to write. */
export function repeatsSection(heading, report) {
  const title = `## ${heading} (${today()})`;
  if (!report.groups.length) return `${title}\nNothing repeats (${report.calls} calls).\n`;
  const repeated = report.groups.reduce((n, g) => n + g.count, 0);
  const lines = [
    title,
    `${repeated} of ${report.calls} calls repeat in ${report.groups.length} groups, est. ${usd(groupsUsd(report))} of ${usd(report.usd)}`,
  ];
  for (const g of report.groups) {
    const inputs = g.slots.map((x) => `<${x.kind}>: ${x.values.join(", ")}`).join("; ");
    // the repo the calls act on: an accepted script goes there (cc-spend ≥ repos)
    const repos = g.repos ?? [];
    const where =
      repos.length > 1
        ? ` · repos ${repos.map((x) => `${x.repo ?? "no repo"} (${x.count})`).join(", ")}`
        : repos[0]?.repo
          ? ` · repo ${repos[0].repo}`
          : "";
    lines.push(
      `- ${g.count}× ${usd(g.usd)} ${g.tool} ${code(g.template)}${inputs ? ` · inputs ${inputs}` : " · same call"}${g.variants > 1 ? ` · e.g. ${code(g.example)}` : ""}${where}`,
    );
  }
  // calls made one after the other again and again: one script for the whole routine (cc-spend ≥ sequences)
  for (const q of report.sequences ?? []) {
    lines.push(
      `- seq ${q.count}× ${usd(q.usd)} ${q.steps.map((x) => `${x.tool} ${code(x.template)}`).join(" → ")}`,
    );
  }
  lines.push(
    "Proposal per line: deterministic script (stdlib, inputs = slots, stdout = only what the model needed from the call, exit ≠ 0 on error, self-test), named in the repo's CLAUDE.md «Tools» line or a skill. Accepted → new task (protocol step 7).",
  );
  return `${lines.join("\n")}\n`;
}

/** Asks cc-spend for the repeated calls of one task (or of the repo), appends the proposals, returns one line. */
export function repeats(spec, tid, { session, project, run = ccSpend } = {}) {
  let args;
  let heading;
  let name;
  if (project) {
    const dir = path.resolve(project);
    args = ["repeats", "30d", "--project", dir, "--json"];
    heading = `Repo ${dir} · last 30 days`;
    name = "repo";
  } else {
    if (!tid) throw new SpecError("repeats: give T<nn> or --project DIR");
    if (!session)
      throw new SpecError("repeats: no session id (CLAUDE_CODE_SESSION_ID or --session)");
    const since = doingSince(spec, tid);
    if (!since) throw new SpecError(`repeats: no «${tid} DOING since» line in log.md`);
    args = ["repeats", "--session", session, "--since", since, "--json"];
    heading = `${tid} · session ${session.slice(0, 8)} · since ${since}`;
    name = tid;
  }
  const report = JSON.parse(run(args));
  mkdirSync(path.join(spec, "automations"), { recursive: true });
  const rel = `automations/${name}.md`;
  const file = path.join(spec, rel);
  if (!existsSync(file)) writeFileSync(file, `# Repeated operations: ${name}\n`);
  appendFileSync(file, `\n${repeatsSection(heading, report)}`);
  return report.groups.length
    ? `Repeats: ${report.groups.length} script candidates, est. ${usd(groupsUsd(report))} → ${rel}`
    : "Repeats: none";
}

export function resume(spec) {
  const dir = path.resolve(spec);
  const open = rows(path.join(dir, "tasks.md"))
    .filter((l) => /^\| T\d+ \|/.test(l))
    .map(cellsOf);
  const openIds = new Set(open.map((r) => r[0]));
  const ready = (r) => (r[3].match(/T\d+/g) ?? []).every((n) => !openIds.has(n));
  const pick =
    open.find((r) => r[4].startsWith("DOING")) ??
    open.find((r) => ["TODO", "GATE"].includes(r[4].split(/\s+/)[0]) && ready(r));
  const main = path.join(dir, "main.md");
  if (!pick && open.length > 0) {
    // Open work, none can run (BLOCKED, or Needs that wait on it): the user must unblock one.
    const waits = open.map((r) => `${r[0]} ${r[4]}`).join("; ");
    return `Follow ${main}: no task can run (waits on the user: ${waits})`;
  }
  if (!pick) return `Spec done: no open task. Spec: ${main}`;
  const [tid, , model, , st, , file] = pick;
  const cp = path.join(dir, "checkpoints", `${tid}.md`);
  const k = existsSync(cp) && st.startsWith("DOING") ? countCheckpoints(read(cp)) : 0;
  const gate = st.startsWith("GATE") ? ` (waits on the user: ${st})` : "";
  const at = k ? `, checkpoint ${k}` : "";
  return `Follow ${main}: ${tid} ${model}${at}${gate} (${path.join(dir, file)})`;
}

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Gaps that would stop a fresh session from resuming tid from its newest checkpoint; [] = ready. */
export function verify(spec, tid) {
  const dir = path.resolve(spec);
  const cp = path.join(dir, "checkpoints", `${tid}.md`);
  const sections = existsSync(cp)
    ? read(cp)
        .split(/^## Checkpoint \d+.*$/m)
        .slice(1)
    : [];
  if (sections.length === 0) return [`no checkpoint section in checkpoints/${tid}.md`];
  const k = sections.length;
  const newest = sections[k - 1];
  const low = newest.toLowerCase();
  const gaps = CHECKPOINT_FIELDS.filter((f) => !low.includes(f)).map(
    (f) => `checkpoint ${k} has no «${f}» line`,
  );
  // Knowledge: ids must exist in context.md, notes/ files in the folder (a fresh session loads them by name).
  const knowledge = fieldOf(newest, "knowledge");
  const { missing } = show(dir, [...new Set(knowledge.match(ID_RE) ?? [])]);
  for (const id of missing) gaps.push(`Knowledge names ${id}: not in context.md`);
  for (const [, f] of knowledge.matchAll(/(?:^|[\s`(])(notes\/[^\s`'")|,]+)/g)) {
    const note = f.replace(/[.:;]+$/, "");
    if (!existsSync(path.join(dir, note))) gaps.push(`Knowledge names ${note}: no such file`);
  }
  const taskLines = rows(path.join(dir, "tasks.md"));
  const row = taskLines.find((l) => l.startsWith(`| ${tid} |`)) ?? "";
  if (!row.includes(" DOING ") || !row.includes(`checkpoint ${k}`)) {
    gaps.push(`tasks.md: ${tid} must be DOING with Evidence «checkpoint ${k}: …»`);
  }
  const current = read(path.join(dir, "main.md"))
    .split("## Current state")
    .at(-1)
    .split("\n## ")[0];
  if (!current.includes(tid) || !current.includes(`§ ${k}`)) {
    gaps.push(
      `main.md Current state must say «Paused at ${tid} step <s>, checkpoint checkpoints/${tid}.md § ${k}»`,
    );
  }
  const tasksDir = path.join(dir, "tasks");
  const hasFile =
    existsSync(tasksDir) &&
    readdirSync(tasksDir).some((f) => f.startsWith(`${tid}-`) && f.endsWith(".md"));
  if (
    !new RegExp(`^\\| ${tid} \\|.*\\| tasks/${tid}-\\S+\\.md \\|`, "m").test(
      taskLines.join("\n"),
    ) ||
    !hasFile
  ) {
    gaps.push(`task file tasks/${tid}-*.md missing`);
  }
  if (git(dir, "status", "--porcelain").out)
    gaps.push("spec folder has uncommitted changes: run «commit» first");
  const ctxFile = path.join(dir, "context.md");
  const ctx = existsSync(ctxFile) ? read(ctxFile) : "";
  const repos = new Set();
  // Absolute paths: POSIX `/x…` and Windows `C:\x…` / `C:/x…`.
  // Two segments at least, so a slash command (`/clear`) is not a path. Each path once: one git call each.
  const paths = new Set(
    [
      ...`${ctx}\n${newest}`.matchAll(
        /(?:^|[\s`(])((?:[A-Za-z]:)?[\\/][A-Za-z][^\s`'")|,\\/]*[\\/][^\s`'")|,]+)/gm,
      ),
    ].map((m) => m[1].replace(/[.:;]+$/, "")),
  );
  for (const p of paths) {
    const top = git(isDir(p) ? p : path.dirname(p), "rev-parse", "--show-toplevel");
    if (top.ok && path.resolve(top.out) !== dir) repos.add(path.resolve(top.out));
    const line = newest.split("\n").find((l) => l.includes(p)) ?? "";
    if (newest.includes(p) && !existsSync(p) && !line.toLowerCase().includes("delet")) {
      gaps.push(`path in checkpoint does not exist: ${p}`);
    }
  }
  const repoList = [...repos].sort();
  // A SHA has a digit and a letter, and is not a piece of a path, id or number (1000000, a UUID part).
  const shas = (newest.match(/(?<![\w/\\.-])[0-9a-f]{7,40}(?![\w/\\.-])/g) ?? []).filter(
    (x) => /\d/.test(x) && /[a-f]/.test(x),
  );
  for (const sha of [...new Set(shas)].sort()) {
    if (!repoList.some((r) => git(r, "cat-file", "-e", `${sha}^{commit}`).ok)) {
      gaps.push(
        `SHA ${sha} not found in ${repoList.length ? repoList.join(", ") : "any repo (no repo path in context.md)"}`,
      );
    }
  }
  for (const r of repoList) {
    if (git(r, "status", "--porcelain", "--untracked-files=no").out) {
      gaps.push(`repo ${r} has uncommitted changes: commit them as wip(${tid})`);
    }
  }
  return gaps;
}

function selfTest() {
  const root = mkdtempSync(path.join(tmpdir(), "spec-tool-"));
  try {
    const home = path.join(root, "specs");
    const created = newSpec(home, "Ship the Thing!");
    assert.equal(path.basename(created), `${today()}-ship-the-thing`);
    assert.ok(existsSync(path.join(created, ".git")), "new runs git init");
    assert.equal(
      path.basename(newSpec(home, "ship the thing")),
      `${today()}-ship-the-thing-2`,
      "never overwrite",
    );
    assert.throws(() => newSpec(home, "!!"), SpecError);

    const s = path.join(root, "s");
    mkdirSync(s);
    const w = (f, t) => writeFileSync(path.join(s, f), t);
    const r = (f) => read(path.join(s, f));
    w("main.md", "# Spec\n## Current state (rewritten every turn)\nold\n\n## MRs\nx\n");
    w(
      "tasks.md",
      "# Tasks\n\n| Id | Task | Model | Needs | Status | Evidence | File |\n|---|---|---|---|---|---|---|\n" +
        "| T01 | a | opus | - | DOING | | tasks/T01-a.md |\n| T02 | b | opus | T01 | TODO | | tasks/T02-b.md |\n",
    );
    w("context.md", "# C\n## Facts\n- F1 x\n\n## Decisions\n- D3 y\n");
    assert.equal(nextId(s, "F"), "F2");
    assert.equal(nextId(s, "D"), "D4");
    assert.equal(nextId(s, "T"), "T03");
    assert.equal(nextId(s, "P"), "P01");
    assert.equal(add(s, "Decisions", "z"), "D4");
    assert.ok(r("context.md").split("## Decisions")[1].includes("- D4 ("));
    assert.throws(() => add(s, "Nope", "z"), SpecError);
    state(s, "new");
    assert.ok(
      r("main.md").includes("Updated") &&
        !r("main.md").includes("old") &&
        r("main.md").includes("## MRs"),
    );
    log(s, "T01 x");
    assert.ok(r("log.md").includes("T01 x"));
    status(s, "T01", "DONE", "sha");
    assert.ok(
      !r("tasks.md").includes("| T01 | a") && r("tasks-done.md").includes("| DONE | sha |"),
    );
    assert.equal(nextId(s, "T"), "T03", "closed ids still count");
    task(s, "T03", "New thing", "opus", "T02", "T02");
    assert.ok(r("tasks.md").indexOf("| T03 |") < r("tasks.md").indexOf("| T02 |"), "--before");
    assert.equal(checkpoint(s, "T02", "a"), 1);
    assert.equal(checkpoint(s, "T02", "b"), 2);
    assert.ok(verify(s, "T02").some((g) => g.includes("no «steps done»")));
    assert.deepEqual(verify(s, "T09"), ["no checkpoint section in checkpoints/T09.md"]);

    const repo = path.join(s, "repo");
    mkdirSync(repo);
    const id = ["-c", "core.hooksPath=/dev/null", "-c", "user.name=t", "-c", "user.email=t@t"];
    const g = (cwd, ...a) =>
      assert.equal(spawnSync("git", a, { cwd }).status, 0, `git ${a.join(" ")}`);
    g(repo, "init", "-q");
    writeFileSync(path.join(repo, "f.txt"), "x");
    g(repo, "add", "-A");
    g(repo, ...id, "commit", "-qm", "wip");
    const sha = git(repo, "rev-parse", "--short", "HEAD").out;
    w("context.md", `${r("context.md")}\n## Repos and state\n- app ${repo}\n`);
    mkdirSync(path.join(s, "tasks"));
    w(path.join("tasks", "T02-b.md"), "# T02\n");
    checkpoint(
      s,
      "T02",
      `Steps done: 1\nIn progress: 2\nSteps left: 3\nNext command: make\nFiles: ${path.join(repo, "f.txt")}\nWIP SHAs: ${sha}\nKnowledge: F1 D4\n`,
    );
    status(s, "T02", "DOING", "checkpoint 3: 1");
    state(s, "Paused at T02 step 2, checkpoint checkpoints/T02.md § 3");
    g(s, "init", "-q");
    w(".gitignore", "repo/\n");
    g(s, "add", "-A");
    g(s, ...id, "commit", "-qm", "x");
    assert.deepEqual(verify(s, "T02"), []);
    writeFileSync(path.join(repo, "f.txt"), "y");
    assert.ok(verify(s, "T02").some((x) => x.includes("uncommitted")));

    const line = resume(s);
    assert.ok(
      line.startsWith(`Follow ${path.join(path.resolve(s), "main.md")}: T02 opus, checkpoint 3 (`),
      line,
    );
    assert.ok(line.endsWith(`${path.join("tasks", "T02-b.md")})`), line);
    status(s, "T02", "DONE", "x");
    assert.ok(resume(s).includes(": T03 opus ("), resume(s));
    status(s, "T03", "GATE merge", "");
    assert.ok(resume(s).includes(" (waits on the user: GATE merge) ("), resume(s));
    status(s, "T03", "DONE", "x");
    assert.ok(resume(s).startsWith("Spec done"), resume(s));

    w(path.join("tasks", "T02-b.md"), "# T02 edited\n");
    assert.throws(() => commit(s, "bad"), /frozen task files changed/);
    git(s, "checkout", "--", "tasks/T02-b.md");
    rmSync(path.join(s, "tasks", "T02-b.md"));
    assert.throws(() => commit(s, "bad"), /fix forward\): tasks\/T02-b\.md/, "deleted");
    git(s, "checkout", "--", "tasks/T02-b.md");

    // A user's hooks never run in the spec folder (a failing one would block the commit).
    const hooks = path.join(root, "hooks");
    mkdirSync(hooks);
    writeFileSync(path.join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    g(s, "config", "core.hooksPath", hooks);
    g(s, "config", "user.email", "t@t");
    g(s, "config", "user.name", "t");
    log(s, "hooks off");
    assert.ok(commit(s, "with hooks").includes("with hooks"), "commit skips the user's hooks");

    w("context.md", `${r("context.md")}\n## Request\nverbatim ask\n`);
    assert.equal(add(s, "Request", "later ask"), "U1", "Request takes U ids");
    assert.throws(() => add(s, "Read first", "x"), /no id letter/);
    w("context.md", `${r("context.md")}\n## Read first\n`);
    assert.equal(add(s, "Read first", "D4 V1", "D4"), "D4", "--id for a section without ids");

    task(s, "T04", "a|b", "opus", "-", undefined, "TODO");
    status(s, "T04", "BLOCKED needs a|key", "x|y");
    const t04 = r("tasks.md")
      .split("\n")
      .find((l) => l.startsWith("| T04 |"));
    assert.deepEqual(cellsOf(t04).slice(1, 6), [
      "a\\|b",
      "opus",
      "-",
      "BLOCKED needs a\\|key",
      "x\\|y",
    ]);
    task(s, "T05", "after", "opus", "T04", undefined, "TODO");
    assert.ok(resume(s).includes("no task can run (waits on the user: T04 BLOCKED"), resume(s));

    const cp2 = `Steps done: 1 (1000000 tokens)\nIn progress: 2\nSteps left: 3\nNext command: /clear\nFiles: ${path.join(repo, "f.txt")} in /tmp/x-71844435-ed67-9c64bf0f9f03/y\nWIP SHAs: ${sha}\nKnowledge: none\n`;
    status(s, "T04", "DOING", "checkpoint 1: 1");
    checkpoint(s, "T04", cp2);
    mkdirSync(path.join(s, "tasks"), { recursive: true });
    w(path.join("tasks", "T04-a-b.md"), "# T04\n");
    state(s, "Paused at T04 step 2, checkpoint checkpoints/T04.md § 1");
    writeFileSync(path.join(repo, "f.txt"), "x");
    log(s, "cp");
    commit(s, "T04 checkpoint 1");
    const gaps = verify(s, "T04");
    assert.ok(!gaps.some((x) => x.startsWith("SHA") || x.endsWith(": /clear")), gaps.join("; "));
    assert.ok(
      gaps.some((x) => x.includes("/tmp/x-71844435")),
      "a real missing path is still a gap",
    );

    // Research-only checkpoint: no repo change, knowledge as ids + a notes file, loaded by name.
    w(
      "context.md",
      `${r("context.md")}\n## Facts\n- F7 (d) src/x.ts \`run\` reads y\n  detail line\n`,
    );
    mkdirSync(path.join(s, "notes"), { recursive: true });
    w(path.join("notes", "T04-map.md"), "# map\n");
    checkpoint(
      s,
      "T04",
      "Steps done: read src/x.ts\nIn progress: none\nSteps left: 2\nNext command: edit run\nFiles: none\nWIP SHAs: none\nKnowledge:\n- F7 run reads y\n- notes/T04-map.md\n- F99\n- notes/gone.md\n",
    );
    const rg = verify(s, "T04");
    assert.ok(rg.includes("Knowledge names F99: not in context.md"), rg.join("; "));
    assert.ok(rg.includes("Knowledge names notes/gone.md: no such file"), rg.join("; "));
    assert.ok(!rg.some((x) => x.includes("F7") || x.includes("T04-map")), rg.join("; "));
    assert.deepEqual(show(s, ["F7", "F99"]), {
      text: "- F7 (d) src/x.ts `run` reads y\n  detail line",
      missing: ["F99"],
    });

    // Repeats: DOING logs its start, `repeats` asks cc-spend for the calls since then.
    status(s, "T05", "DOING", "");
    const since = doingSince(s, "T05");
    assert.ok(since && !Number.isNaN(Date.parse(since)), r("log.md"));
    assert.equal(doingSince(s, "T55"), null);
    const asked = [];
    const report = {
      calls: 9,
      usd: 2,
      groups: [
        {
          tool: "Bash",
          template: "pnpm vitest run <path>",
          count: 3,
          variants: 2,
          usd: 0.5,
          slots: [{ kind: "path", values: ["a.ts", "b.ts"] }],
          example: "pnpm vitest run a.ts",
          repos: [{ repo: "/r/a", count: 3 }],
        },
        {
          tool: "Read",
          template: "{`x`}",
          count: 2,
          variants: 1,
          usd: 0.25,
          slots: [],
          example: "",
          repos: [
            { repo: "/r/a", count: 1 },
            { repo: null, count: 1 },
          ],
        },
      ],
      sequences: [
        {
          steps: [
            { tool: "Read", template: "{`x`}" },
            { tool: "Bash", template: "pnpm vitest run <path>" },
          ],
          count: 2,
          usd: 0.5,
        },
      ],
    };
    const fake = (args) => (asked.push(args), JSON.stringify(report));
    assert.equal(
      repeats(s, "T05", { session: "abcdef123456", run: fake }),
      "Repeats: 2 script candidates, est. $0.75 → automations/T05.md",
    );
    assert.deepEqual(asked[0], [
      "repeats",
      "--session",
      "abcdef123456",
      "--since",
      since,
      "--json",
    ]);
    const auto = r(path.join("automations", "T05.md"));
    assert.ok(auto.includes("5 of 9 calls repeat in 2 groups, est. $0.75 of $2.00"), auto);
    assert.ok(
      auto.includes(
        "- 3× $0.50 Bash `pnpm vitest run <path>` · inputs <path>: a.ts, b.ts · e.g. `pnpm vitest run a.ts` · repo /r/a",
      ),
      auto,
    );
    assert.ok(
      auto.includes("- 2× $0.25 Read `` {`x`} `` · same call · repos /r/a (1), no repo (1)"),
      auto,
    );
    assert.ok(
      auto.includes("- seq 2× $0.50 Read `` {`x`} `` → Bash `pnpm vitest run <path>`"),
      auto,
    );
    const none = () => JSON.stringify({ calls: 1, usd: 0, groups: [] });
    assert.equal(repeats(s, null, { project: repo, run: none }), "Repeats: none");
    assert.ok(r(path.join("automations", "repo.md")).includes("Nothing repeats (1 calls)."));
    assert.throws(() => repeats(s, "T05", { run: fake }), /no session id/);
    assert.throws(() => repeats(s, "T55", { session: "x", run: fake }), /no «T55 DOING since»/);
    assert.throws(() => repeats(s, undefined, { session: "x", run: fake }), /give T<nn>/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  console.log("self-test done");
}

function main(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      spec: { type: "string" },
      "self-test": { type: "boolean" },
      help: { type: "boolean", short: "h" },
      id: { type: "string" },
      model: { type: "string", default: "opus" },
      needs: { type: "string", default: "-" },
      before: { type: "string" },
      status: { type: "string", default: "TODO" },
      session: { type: "string" },
      project: { type: "string" },
    },
  });
  if (o["self-test"]) return selfTest();
  const [cmd, a, b, c] = positionals;
  if (o.help || !cmd) return console.log(HELP);
  if (cmd === "new") return console.log(newSpec(specHome(), positionals.slice(1).join(" ")));
  const need = (...xs) => {
    if (xs.some((x) => x === undefined))
      throw new SpecError(`${cmd}: missing argument (see --help)`);
  };
  const s = findSpec(o.spec);
  switch (cmd) {
    case "next":
      need(a);
      return console.log(nextId(s, a.toUpperCase()));
    case "add":
      need(a, b);
      return console.log(add(s, a, b, o.id));
    case "state":
      need(a);
      return state(s, a);
    case "log":
      need(a);
      return log(s, a);
    case "status":
      need(a, b);
      return status(s, a, b, c ?? "");
    case "task":
      need(a, b);
      return console.log(task(s, a, b, o.model, o.needs, o.before, o.status));
    case "checkpoint":
      need(a, b);
      return console.log(
        `checkpoint ${checkpoint(s, a, b === "-" ? readFileSync(0, "utf8") : read(b))}`,
      );
    case "show": {
      need(a);
      const { text, missing } = show(s, positionals.slice(1));
      if (text) console.log(text);
      if (missing.length) console.error(`not in context.md: ${missing.join(" ")}`);
      process.exitCode = missing.length ? 1 : 0;
      return;
    }
    case "commit":
      need(a);
      return console.log(commit(s, a));
    case "resume":
      return console.log(resume(s));
    case "verify": {
      need(a);
      const gaps = verify(s, a);
      console.log(gaps.length ? gaps.map((x) => `✖ ${x}`).join("\n") : `Resume verified: ${a}`);
      process.exitCode = gaps.length ? 1 : 0;
      return;
    }
    case "repeats":
      return console.log(
        repeats(s, a, {
          session: o.session ?? process.env.CLAUDE_CODE_SESSION_ID,
          project: o.project,
        }),
      );
    default:
      throw new SpecError(`unknown command: ${cmd} (see --help)`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof SpecError) && error?.code !== "ERR_PARSE_ARGS_UNKNOWN_OPTION") throw error;
  console.error(error.message);
  process.exitCode = 1;
}
