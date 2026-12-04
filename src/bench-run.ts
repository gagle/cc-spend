// `bench` I/O: the git snapshot and worktree, the config fingerprint, one headless `claude -p` per run, and
// the label files under `~/.config/cc-spend/bench/<name>/`. The pure parts live in `src/bench.ts`.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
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
  type BenchArm,
  type BenchCompareArgs,
  type BenchCurveArgs,
  type BenchLabel,
  type BenchRecipe,
  type BenchRun,
  type BenchRunArgs,
  type BenchStepRun,
  type BenchSuiteArgs,
  compareLabels,
  type Fingerprint,
  fingerprintDiff,
  parseResult,
  recipeOf,
  renderComparison,
  runProblem,
  SESSION_VARS,
  sumSteps,
  transcriptMetrics,
  withBaseline,
} from "./bench.js";
import { curvePoints, mermaidCurve, renderCurve, type SuiteCase } from "./bench-curve.js";
import { CONFIG_ROOT_DIR } from "./config.js";
import { sessionFiles } from "./session-report.js";
import { assetsDir } from "./statusline-shared.js";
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
 * Inside a folder, dot entries (`.state/`, `.DS_Store`) and `manifest.json` are left out: tools rewrite them
 * on every run or sync (spec state, synced-skills timestamps), so they would make one setup look like two.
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
        if (entry.startsWith(".") || entry === "manifest.json") continue;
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
    if (RECORDED_ENV.test(key) && !SESSION_VARS.includes(key))
      out[key] = SECRET_ENV.test(key) ? "set" : (env[key] as string);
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
function runStep(ctx: RunContext, prompt: string, model: string | undefined): BenchStepRun {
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
      ...(model === undefined ? ctx.claudeArgs : ["--model", model, ...ctx.args.claudeArgs]),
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

/** Stdout of a shell command run in the run's folder with the run's env, trimmed. */
function shellOut(ctx: RunContext, command: string): string {
  return spawnSync(command, {
    cwd: ctx.cwd,
    env: ctx.env,
    shell: true,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).stdout.trim();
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
    const at = Math.min(steps.length, ctx.prompts.length - 1);
    // --next-prompt: a repeated step gets what the last one left (a /spec resume line), as a person would paste
    const next = ctx.args.nextPrompt;
    const prompt =
      next !== undefined && steps.length >= ctx.prompts.length ? shellOut(ctx, next) : "";
    const step = runStep(
      ctx,
      prompt === "" ? (ctx.prompts[at] as string) : prompt,
      ctx.args.steps[at]?.model,
    );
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

interface Prepared {
  readonly args: BenchRunArgs;
  readonly prompts: ReadonlyArray<string>;
  readonly top: string | null;
  readonly snapshot: { readonly tree: string; readonly commit: string } | null;
  readonly fingerprint: Fingerprint;
  readonly ctx: RunContext;
  readonly work: string;
}

/** Snapshot, fingerprint and run context of one label: everything a run needs before it starts. */
function prepareBench(args: BenchRunArgs, cwd: string, log: (line: string) => void): Prepared {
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
    prompt: sha(
      prompts.join("\u0000") +
        (args.until === null ? "" : `\u0000until:${args.until}`) +
        (args.nextPrompt === undefined ? "" : `\u0000next:${args.nextPrompt}`) +
        args.steps
          .map((step, i) =>
            step.model === undefined ? "" : `\u0000model ${String(i)}:${step.model}`,
          )
          .join(""),
    ),
    tree: snapshot?.tree ?? null,
    args: claudeArgs,
    env: envFingerprint(env),
    files: configFiles(top),
  };
  const ctx: RunContext = { args, prompts, cwd: work, scratch, env, claudeArgs, log };
  return { args, prompts, top, snapshot, fingerprint, ctx, work };
}

/** One run of a prepared label, from a reset worktree. */
function runPrepared(p: Prepared, warmup: boolean, name: string): BenchRun {
  if (!p.args.inPlace)
    resetWorktree(p.top as string, p.work, (p.snapshot as { commit: string }).commit);
  return runOnce(p.ctx, warmup, name);
}

function saveRuns(p: Prepared, runs: ReadonlyArray<BenchRun>): void {
  saveLabel({
    schemaVersion: BENCH_SCHEMA,
    name: p.args.name,
    label: p.args.label,
    createdAt: new Date().toISOString(),
    prompt: p.prompts.join("\n---\n"),
    fingerprint: p.fingerprint,
    runs,
    recipe: recipeOf(p.args, p.prompts),
  });
}

/** `bench run`: snapshot, then warm-up and measured runs, each from the same files; saves the label. */
export function runBench(args: BenchRunArgs, cwd: string, log: (line: string) => void): number {
  const p = prepareBench(args, cwd, log);
  const total = args.warmup + args.runs;
  const stepsAtMost =
    args.until === null ? p.prompts.length : Math.max(p.prompts.length, args.maxSteps);
  log(
    `bench ${args.name} · ${args.label}: ${String(args.warmup)} warm-up + ${String(args.runs)} run(s) in ${p.work}, up to ${usd4(total * stepsAtMost * args.budget)} (--budget ${usd4(args.budget)} each step)`,
  );
  const runs: Array<BenchRun> = [];
  for (let i = 0; i < total; i++) {
    const warmup = i < args.warmup;
    const name = warmup
      ? `warm-up ${String(i + 1)}/${String(args.warmup)}`
      : `run ${String(i + 1 - args.warmup)}/${String(args.runs)}`;
    const run = runPrepared(p, warmup, name);
    runs.push(run);
    log(`  ${name} · ${facts(run)} · ${run.problem === null ? "ok" : `dropped: ${run.problem}`}`);
  }
  const replaced = listLabels(args.name).find((file) => file.label === args.label);
  saveRuns(p, runs);
  if (replaced !== undefined)
    log(`replaced the earlier ${args.label} (${String(replaced.runs.length)} runs)`);
  const counted = runs.filter((run) => !run.warmup && run.ok).length;
  log(
    `saved ${labelFile(args.name, args.label)}: ${String(counted)} of ${String(args.runs)} run(s) count`,
  );
  return counted > 0 ? 0 : 1;
}

/** `<package>/assets/bench`: the fixture repo, the graded cases and their hidden checks. */
export const suiteAssets = (): string => path.join(assetsDir(), "bench");

export function loadCases(assets: string): ReadonlyArray<SuiteCase> {
  const file = JSON.parse(readFileSync(path.join(assets, "cases.json"), "utf8")) as {
    cases: ReadonlyArray<SuiteCase>;
  };
  return file.cases;
}

/** A fresh git repo of the fixture: same files and commit every time, so every suite run starts alike. */
function makeFixture(source: string, dest: string): void {
  rmSync(dest, { recursive: true, force: true });
  cpSync(source, dest, { recursive: true });
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "cc-spend bench",
    GIT_AUTHOR_EMAIL: "bench@cc-spend.invalid",
    GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
    GIT_COMMITTER_NAME: "cc-spend bench",
    GIT_COMMITTER_EMAIL: "bench@cc-spend.invalid",
    GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
  };
  git(["init", "-q"], dest, env);
  git(["add", "-A"], dest, env);
  git(["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", "fixture"], dest, env);
}

/** The `bench run` args of one case in one arm. The /spec arm plans, then runs tasks until the spec is done. */
export function suiteRunArgs(
  suite: BenchSuiteArgs,
  c: SuiteCase,
  arm: BenchArm,
  assets: string,
  specTool: string,
): BenchRunArgs {
  const name = `${suite.name}.${c.id}`;
  const scratch = path.join(benchDir(name), "scratch");
  const spec = arm === "spec";
  return {
    kind: "run",
    name,
    label: `${suite.label}.${arm}`,
    steps: spec
      ? [
          { kind: "text", value: `/spec ${c.prompt}`, model: suite.planModel },
          {
            kind: "text",
            value: `Follow the main.md of the only spec folder under ${scratch}: run the next task on this session model (benchmark: no model switch), then stop.`,
          },
        ]
      : [{ kind: "text", value: c.prompt }],
    until: spec
      ? `node ${JSON.stringify(specTool)} --spec "$(ls -d "$CC_SPEND_BENCH_SCRATCH"/*/ | head -1)" resume | grep -q "^Spec done"`
      : null,
    maxSteps: suite.maxSteps,
    runs: suite.runs,
    warmup: 0,
    model: suite.model,
    budget: suite.budget,
    check: `node --test && node ${JSON.stringify(path.join(assets, "checks", c.check))}`,
    claude: suite.claude,
    env: spec ? { SPEC_HOME: scratch, ...suite.env } : suite.env,
    inPlace: false,
    claudeArgs: suite.claudeArgs,
    baseline: null,
    given: [],
  };
}

/** Same recipe but for the number of runs, which a top-up changes. */
const sameRecipe = (a: BenchRecipe | undefined, b: BenchRecipe): boolean =>
  a !== undefined && JSON.stringify({ ...a, runs: 0 }) === JSON.stringify({ ...b, runs: 0 });

const counted = (runs: ReadonlyArray<BenchRun>): number =>
  runs.filter((run) => !run.warmup && run.ok).length;

/**
 * `bench suite`: every case × arm on a fresh fixture repo, interleaved (round 1 of every case and arm, then
 * round 2…) so cache warmth and time of day hit every arm alike. A label kept from an earlier suite run
 * with the same fingerprint and recipe is topped up, not run again. Round 1 with no counted run in some
 * case × arm stops the suite (the rest would be paid for nothing). Each run saves its label at once.
 */
export function runSuite(
  args: BenchSuiteArgs,
  log: (line: string) => void,
  assets = suiteAssets(),
): { readonly code: number; readonly report: string } {
  const all = loadCases(assets);
  const unknown = args.cases.filter((id) => !all.some((c) => c.id === id));
  if (unknown.length > 0) {
    throw new Error(
      `bench suite has no case ${unknown.join(", ")} (has: ${all.map((c) => c.id).join(", ")})`,
    );
  }
  const cases = args.cases.length === 0 ? all : all.filter((c) => args.cases.includes(c.id));
  const specTool = path.join(homedir(), ".claude", "skills", "spec", "spec-tool.mjs");
  if (args.arms.includes("spec") && !existsSync(specTool)) {
    throw new Error(`the /spec arm needs the /spec skill (${specTool}): run cc-spend init`);
  }
  const fixture = path.join(benchDir(args.name), "fixture");
  makeFixture(path.join(assets, "fixture"), fixture);
  const jobs = cases.flatMap((c) =>
    args.arms.map((arm) => {
      const p = prepareBench(suiteRunArgs(args, c, arm, assets, specTool), fixture, log);
      const kept = listLabels(p.args.name).find((label) => label.label === p.args.label);
      if (kept !== undefined) {
        const changed = [
          ...fingerprintDiff(kept.fingerprint, p.fingerprint),
          ...(sameRecipe(kept.recipe, recipeOf(p.args, p.prompts)) ? [] : ["bench flags"]),
        ];
        if (changed.length > 0) {
          throw new Error(
            `bench ${p.args.name} label ${p.args.label} was saved with another setup (${changed.join(" · ")}): pick another --label, or delete ${labelFile(p.args.name, p.args.label)} to start over`,
          );
        }
      }
      return { c, arm, p, runs: [...(kept?.runs ?? [])] };
    }),
  );
  const steps = (arm: BenchArm): number => (arm === "spec" ? args.maxSteps : 1);
  const todo = jobs.reduce(
    (sum, job) => sum + Math.max(0, args.runs - counted(job.runs)) * steps(job.arm),
    0,
  );
  log(
    `bench suite ${args.name} · ${args.label}: ${String(cases.length)} case(s) × ${args.arms.join(" + ")} × ${String(args.runs)} run(s), model ${args.model}, up to ${usd4(todo * args.budget)} (--budget ${usd4(args.budget)} each step)`,
  );
  for (let round = 0; round < args.runs; round++) {
    for (const job of jobs) {
      if (counted(job.runs) > round) continue;
      const run = runPrepared(job.p, false, `${job.c.id} ${job.arm} run ${String(round + 1)}`);
      job.runs.push(run);
      saveRuns(job.p, job.runs);
      log(
        `  ${job.c.id} ${job.arm} run ${String(round + 1)}/${String(args.runs)} · ${facts(run)} · ${run.problem === null ? "ok" : `dropped: ${run.problem}`}`,
      );
    }
    const dead = jobs.filter((job) => counted(job.runs) === 0);
    if (round === 0 && dead.length > 0) {
      return {
        code: 1,
        report: `bench suite ${args.name}: stopped after round 1, no run counted for ${dead.map((job) => `${job.c.id} ${job.arm}`).join(", ")}`,
      };
    }
  }
  return {
    code: 0,
    report: curveBench(
      { kind: "curve", name: args.name, format: "text", baseline: args.baseline },
      assets,
    ),
  };
}

/** `bench curve`: what every label of a suite cost on each case, as a table and chart (or JSON, Mermaid). */
export function curveBench(args: BenchCurveArgs, assets = suiteAssets()): string {
  const entries = loadCases(assets)
    .map((c) => ({ case: c, labels: listLabels(`${args.name}.${c.id}`) }))
    .filter((entry) => entry.labels.length > 0);
  const points = curvePoints(entries);
  if (points.length === 0) {
    throw new Error(
      `bench suite ${args.name} has no counted run: cc-spend bench suite ${args.name}`,
    );
  }
  if (args.format === "json") return JSON.stringify(points, null, 2);
  if (args.format === "mermaid") return mermaidCurve(points).join("\n");
  return renderCurve(args.name, points, args.baseline).join("\n");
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
