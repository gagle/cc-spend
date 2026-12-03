// `bench` I/O: the git snapshot and worktree, the config fingerprint, one headless `claude -p` per run, and
// the label files under `~/.config/cc-spend/bench/<name>/`. The pure parts live in `src/bench.ts`.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import {
  BENCH_SCHEMA,
  type BenchCompareArgs,
  type BenchLabel,
  type BenchRun,
  type BenchRunArgs,
  type BenchStepRun,
  compareLabels,
  type Fingerprint,
  parseResult,
  recipeOf,
  renderComparison,
  runProblem,
  sumSteps,
  transcriptMetrics,
  withBaseline,
} from "./bench.js";
import { CONFIG_ROOT_DIR } from "./config.js";
import { sessionFiles } from "./session-report.js";
import { scopeOf } from "./transcript-index.js";

export const benchDir = (name: string): string => path.join(CONFIG_ROOT_DIR, "bench", name);
const labelFile = (name: string, label: string): string =>
  path.join(benchDir(name), `${label}.json`);

export function saveLabel(file: BenchLabel): void {
  mkdirSync(benchDir(file.name), { recursive: true });
  writeFileSync(labelFile(file.name, file.label), `${JSON.stringify(file, null, 2)}\n`, {
    mode: 0o600,
  });
}

/** Every label of a bench, oldest first; unreadable or foreign files are skipped. */
export function listLabels(name: string): ReadonlyArray<BenchLabel> {
  let entries: ReadonlyArray<string>;
  try {
    entries = readdirSync(benchDir(name));
  } catch {
    return [];
  }
  const labels: Array<BenchLabel> = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    try {
      const file = JSON.parse(readFileSync(path.join(benchDir(name), entry), "utf8")) as BenchLabel;
      if (file.schemaVersion === BENCH_SCHEMA && Array.isArray(file.runs)) labels.push(file);
    } catch {
      // not a label file
    }
  }
  return labels.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
}

const sha = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex").slice(0, 12);

const HASH_FULL_BYTES = 256 * 1024;

/**
 * Content hash of a file or a folder tree ("none" when absent).
 * ponytail: files over 256 KB count by size only (skill data dumps); a same-size edit there goes unseen.
 */
export function hashPath(target: string): string {
  const hash = createHash("sha256");
  let found = false as boolean; // set inside walk
  const walk = (current: string, rel: string, depth: number): void => {
    let stat;
    try {
      stat = statSync(current);
    } catch {
      return;
    }
    found = true;
    if (stat.isDirectory()) {
      if (depth > 8) return;
      for (const entry of readdirSync(current).sort()) {
        walk(path.join(current, entry), `${rel}/${entry}`, depth + 1);
      }
      return;
    }
    hash.update(`${rel}\u0000${String(stat.size)}\u0000`);
    if (stat.size <= HASH_FULL_BYTES) hash.update(readFileSync(current));
  };
  walk(target, "", 0);
  return found ? hash.digest("hex").slice(0, 12) : "none";
}

const USER_CONFIG = [
  "CLAUDE.md",
  "settings.json",
  "rules",
  "skills",
  "agents",
  "commands",
  "output-styles",
];

/** Hashes of the user-level Claude Code config a run reads; repo-level config is in the git tree. */
export function configFiles(top: string | null): Record<string, string> {
  const claudeDir = path.join(homedir(), ".claude");
  const files: Record<string, string> = {};
  for (const entry of USER_CONFIG)
    files[`~/.claude/${entry}`] = hashPath(path.join(claudeDir, entry));
  // other top-level .md files: the targets of `@imports` in CLAUDE.md
  let imports = "";
  try {
    for (const entry of readdirSync(claudeDir).sort()) {
      if (entry.endsWith(".md") && entry !== "CLAUDE.md") {
        imports += `${entry}:${hashPath(path.join(claudeDir, entry))};`;
      }
    }
  } catch {
    // no ~/.claude
  }
  files["~/.claude/*.md"] = imports === "" ? "none" : sha(imports);
  let mcp = "none";
  try {
    const json = JSON.parse(readFileSync(path.join(homedir(), ".claude.json"), "utf8")) as {
      mcpServers?: unknown;
      projects?: Record<string, { mcpServers?: unknown }>;
    };
    mcp = sha(
      JSON.stringify([
        json.mcpServers ?? null,
        top === null ? null : (json.projects?.[top]?.mcpServers ?? null),
      ]),
    );
  } catch {
    // no ~/.claude.json
  }
  files["~/.claude.json mcpServers"] = mcp;
  return files;
}

// Variables that tie a process to the Claude Code session that started it. A bench started from inside a
// session must not hand them on: the run is a session of its own.
const SESSION_VARS = [
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_CHILD_NOTES_DIR",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
];

export function runEnv(
  base: NodeJS.ProcessEnv,
  extra: Readonly<Record<string, string>>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined && !SESSION_VARS.includes(key)) env[key] = value;
  }
  return { ...env, ...extra };
}

const RECORDED_ENV = /^(ANTHROPIC_|CLAUDE_|ENABLE_|DISABLE_|MAX_|MCP_|BASH_)/;
const SECRET_ENV = /TOKEN|KEY|SECRET|PASSWORD|AUTH/;

/** The env vars that steer Claude Code, as recorded in the fingerprint; secrets only as "set". */
export function envFingerprint(env: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(env).sort()) {
    if (RECORDED_ENV.test(key)) out[key] = SECRET_ENV.test(key) ? "set" : (env[key] as string);
  }
  return out;
}

function git(
  args: ReadonlyArray<string>,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return execFileSync("git", args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function gitTop(cwd: string): string | null {
  try {
    return git(["rev-parse", "--show-toplevel"], cwd);
  } catch {
    return null;
  }
}

/**
 * A commit of the whole working copy (tracked edits and untracked files, ignored files left out), built in a
 * throwaway index: the user's index, branch and files are not touched; only git objects are added.
 */
export function snapshotCommit(top: string, indexFile: string): { tree: string; commit: string } {
  rmSync(indexFile, { force: true });
  const env = {
    ...process.env,
    GIT_INDEX_FILE: indexFile,
    GIT_AUTHOR_NAME: "cc-spend bench",
    GIT_AUTHOR_EMAIL: "bench@cc-spend.invalid",
    GIT_COMMITTER_NAME: "cc-spend bench",
    GIT_COMMITTER_EMAIL: "bench@cc-spend.invalid",
  };
  let head: string | null = null;
  try {
    head = git(["rev-parse", "--verify", "-q", "HEAD"], top);
    git(["read-tree", head], top, env);
  } catch {
    // no commit yet
  }
  git(["add", "-A"], top, env);
  const tree = git(["write-tree"], top, env);
  const commit = git(
    ["commit-tree", tree, ...(head === null ? [] : ["-p", head]), "-m", "cc-spend bench snapshot"],
    top,
    env,
  );
  rmSync(indexFile, { force: true });
  return { tree, commit };
}

/** Puts the bench's one worktree (same path every run, so the system prompt's folder never changes) at `commit`. */
export function resetWorktree(top: string, work: string, commit: string): void {
  if (existsSync(path.join(work, ".git"))) {
    try {
      git(["checkout", "--detach", "--force", "-q", commit], work);
      git(["clean", "-fdxq"], work);
      return;
    } catch {
      // the worktree belongs to another repository: make it again
    }
  }
  rmSync(work, { recursive: true, force: true });
  git(["worktree", "prune"], top);
  git(["worktree", "add", "--detach", "-q", work, commit], top);
}

export function claudeVersion(
  claude: string,
  env: Readonly<Record<string, string>>,
): string | null {
  const out = spawnSync(claude, ["--version"], {
    env,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const versions = ((out.stdout as string | null) ?? "").match(/\d+\.\d+\.\d+/g);
  return versions?.at(-1) ?? null;
}

function loadMetrics(sessionId: string): BenchRun["metrics"] {
  const found = sessionFiles(sessionId);
  if (typeof found === "string") return null;
  return transcriptMetrics(
    found.files.map((file) => ({
      scope: scopeOf(file),
      lines: readFileSync(file, "utf8").split("\n"),
    })),
  );
}

interface RunContext {
  readonly args: BenchRunArgs;
  readonly prompts: ReadonlyArray<string>;
  readonly cwd: string;
  readonly scratch: string;
  readonly env: Readonly<Record<string, string>>;
  readonly claudeArgs: ReadonlyArray<string>;
  readonly log: (line: string) => void;
}

/** One headless session: the prompt on stdin, a fresh session id, the result line and its transcripts. */
function runStep(ctx: RunContext, prompt: string): BenchStepRun {
  const sessionId = randomUUID();
  const out = spawnSync(
    ctx.args.claude,
    [
      "-p",
      "--output-format",
      "json",
      "--session-id",
      sessionId,
      "--max-budget-usd",
      String(ctx.args.budget),
      ...ctx.claudeArgs,
    ],
    {
      cwd: ctx.cwd,
      env: ctx.env,
      input: prompt,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "inherit"],
      shell: process.platform === "win32",
    },
  );
  if (out.error !== undefined)
    throw new Error(`Cannot run ${ctx.args.claude}: ${out.error.message}`);
  return { sessionId, result: parseResult(out.stdout), metrics: loadMetrics(sessionId) };
}

/** Exit code of a shell command run in the run's folder with the run's env. */
function shellCode(ctx: RunContext, command: string): number {
  return (
    spawnSync(command, { cwd: ctx.cwd, env: ctx.env, shell: true, stdio: "inherit" }).status ?? 1
  );
}

const usd4 = (value: number): string => `$${value.toFixed(4)}`;
const facts = (run: Pick<BenchRun, "result" | "metrics">): string =>
  `${run.metrics === null ? "?" : usd4(run.metrics.usd)} · ${
    run.result === null ? "?" : `${(run.result.durationMs / 1000).toFixed(1)}s`
  }`;

/**
 * One run: an empty scratch folder, then the steps in order in the same folder (no reset between them),
 * the last one again while `--until` fails, then `--check`. A step that does not succeed ends the run.
 */
function runOnce(ctx: RunContext, warmup: boolean, name: string): BenchRun {
  const at = new Date().toISOString();
  rmSync(ctx.scratch, { recursive: true, force: true });
  mkdirSync(ctx.scratch, { recursive: true });
  const { until, maxSteps } = ctx.args;
  const multi = ctx.prompts.length > 1 || until !== null;
  const steps: Array<BenchStepRun> = [];
  let met = until === null;
  for (;;) {
    const prompt = ctx.prompts[Math.min(steps.length, ctx.prompts.length - 1)] as string;
    const step = runStep(ctx, prompt);
    steps.push(step);
    if (multi) ctx.log(`  ${name} step ${String(steps.length)} · ${facts(step)}`);
    if (runProblem(step.result, step.metrics, null) !== null) break;
    if (steps.length < ctx.prompts.length) continue;
    if (until === null) break;
    met = shellCode(ctx, until) === 0;
    if (met || steps.length >= maxSteps) break;
  }
  const { result, metrics } = sumSteps(steps);
  const check =
    ctx.args.check === null
      ? null
      : { command: ctx.args.check, code: shellCode(ctx, ctx.args.check) };
  const problem = runProblem(
    result,
    metrics,
    check,
    until === null ? null : { met, steps: steps.length },
  );
  return {
    sessionId: (steps[0] as BenchStepRun).sessionId,
    at,
    warmup,
    ok: problem === null,
    problem,
    check,
    result,
    metrics,
    ...(steps.length > 1 ? { steps } : {}),
  };
}

/** `bench run`: snapshot, then warm-up and measured runs, each from the same files; saves the label. */
export function runBench(args: BenchRunArgs, cwd: string, log: (line: string) => void): number {
  const prompts = args.steps.map((step) =>
    step.kind === "text" ? step.value : readFileSync(step.value, "utf8"),
  );
  const top = gitTop(cwd);
  if (top === null && !args.inPlace) {
    throw new Error(
      "Not inside a git repository: bench runs in a worktree of one. Use --in-place to run here.",
    );
  }
  mkdirSync(benchDir(args.name), { recursive: true });
  const snapshot =
    top === null ? null : snapshotCommit(top, path.join(benchDir(args.name), "index.tmp"));
  const work = args.inPlace ? cwd : path.join(benchDir(args.name), "work");
  const scratch = path.join(benchDir(args.name), "scratch");
  const env = runEnv(process.env, { CC_SPEND_BENCH_SCRATCH: scratch, ...args.env });
  const claudeArgs = [...(args.model === null ? [] : ["--model", args.model]), ...args.claudeArgs];
  const fingerprint: Fingerprint = {
    claudeVersion: claudeVersion(args.claude, env),
    mode: args.inPlace ? "in-place" : "worktree",
    // one step without --until hashes as before, so earlier labels still compare
    prompt: sha(prompts.join("\u0000") + (args.until === null ? "" : `\u0000until:${args.until}`)),
    tree: snapshot?.tree ?? null,
    args: claudeArgs,
    env: envFingerprint(env),
    files: configFiles(top),
  };
  const total = args.warmup + args.runs;
  const stepsAtMost =
    args.until === null ? prompts.length : Math.max(prompts.length, args.maxSteps);
  log(
    `bench ${args.name} · ${args.label}: ${String(args.warmup)} warm-up + ${String(args.runs)} run(s) in ${work}, up to ${usd4(total * stepsAtMost * args.budget)} (--budget ${usd4(args.budget)} each step)`,
  );
  const ctx: RunContext = { args, prompts, cwd: work, scratch, env, claudeArgs, log };
  const runs: Array<BenchRun> = [];
  for (let i = 0; i < total; i++) {
    const warmup = i < args.warmup;
    if (!args.inPlace) resetWorktree(top as string, work, (snapshot as { commit: string }).commit);
    const name = warmup
      ? `warm-up ${String(i + 1)}/${String(args.warmup)}`
      : `run ${String(i + 1 - args.warmup)}/${String(args.runs)}`;
    const run = runOnce(ctx, warmup, name);
    runs.push(run);
    log(`  ${name} · ${facts(run)} · ${run.problem === null ? "ok" : `dropped: ${run.problem}`}`);
  }
  const replaced = listLabels(args.name).find((file) => file.label === args.label);
  saveLabel({
    schemaVersion: BENCH_SCHEMA,
    name: args.name,
    label: args.label,
    createdAt: new Date().toISOString(),
    prompt: prompts.join("\n---\n"),
    fingerprint,
    runs,
    recipe: recipeOf(args, prompts),
  });
  if (replaced !== undefined)
    log(`replaced the earlier ${args.label} (${String(replaced.runs.length)} runs)`);
  const counted = runs.filter((run) => !run.warmup && run.ok).length;
  log(
    `saved ${labelFile(args.name, args.label)}: ${String(counted)} of ${String(args.runs)} run(s) count`,
  );
  return counted > 0 ? 0 : 1;
}

/** Repo paths that differ between two labels' snapshots; empty when git cannot tell (worktree gone). */
function changedRepoFiles(name: string, a: BenchLabel, b: BenchLabel): ReadonlyArray<string> {
  const { tree: from } = a.fingerprint;
  const { tree: to } = b.fingerprint;
  if (from === null || to === null || from === to) return [];
  try {
    return git(["diff-tree", "--name-only", "-r", from, to], path.join(benchDir(name), "work"))
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** One label of a bench; the error lists the labels it has. */
function findLabel(labels: ReadonlyArray<BenchLabel>, name: string, label: string): BenchLabel {
  const file = labels.find((entry) => entry.label === label);
  if (file === undefined) {
    throw new Error(
      `bench ${name} has no label ${label} (has: ${labels.map((l) => l.label).join(", ") || "none"})`,
    );
  }
  return file;
}

/**
 * `bench run --baseline <b>`: repeat the baseline label's recipe (prompt steps, model, runs, check,
 * env, claude args) with the flags typed now on top, save the new label, then compare it against
 * the baseline. Exit 1 when no run counts, the change consumes more, or the labels cannot compare.
 */
export function runAgainstBaseline(
  args: BenchRunArgs,
  cwd: string,
  log: (line: string) => void,
): { readonly code: number; readonly report: string } {
  const labels = listLabels(args.name);
  const base = findLabel(labels, args.name, args.baseline as string);
  if (base.recipe === undefined) {
    throw new Error(
      `bench ${args.name} label ${base.label} was saved before --baseline existed: run it again with its prompt`,
    );
  }
  if (runBench(withBaseline(args, base.recipe), cwd, log) !== 0) {
    return {
      code: 1,
      report: `bench ${args.name} · ${args.label}: no run counted, nothing to compare`,
    };
  }
  const b = findLabel(listLabels(args.name), args.name, args.label);
  const comparison = compareLabels(base, b, changedRepoFiles(args.name, base, b));
  const fails = comparison.verdict !== "less" && comparison.verdict !== "noise";
  return { code: fails ? 1 : 0, report: renderComparison(comparison).join("\n") };
}

/** `bench compare`: the two named labels, or the oldest against the newest. */
export function compareBench(args: BenchCompareArgs): string {
  const labels = listLabels(args.name);
  const find = (label: string): BenchLabel => findLabel(labels, args.name, label);
  let a: BenchLabel;
  let b: BenchLabel;
  if (args.a !== null && args.b !== null) {
    a = find(args.a);
    b = find(args.b);
  } else {
    if (labels.length < 2) {
      throw new Error(
        `bench ${args.name} needs two labels to compare (has: ${labels.map((l) => l.label).join(", ") || "none"})`,
      );
    }
    a = labels[0] as BenchLabel;
    b = labels.at(-1) as BenchLabel;
  }
  const comparison = compareLabels(a, b, changedRepoFiles(args.name, a, b));
  return args.json ? JSON.stringify(comparison, null, 2) : renderComparison(comparison).join("\n");
}
