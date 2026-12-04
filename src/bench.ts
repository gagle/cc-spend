// `bench`: run one prompt headless under a label, then compare two labels. This module is pure (args,
// transcript metrics, comparison, rendering); `src/bench-run.ts` does the git, spawn and file work.

import { contextTokens, parseCompaction, parseTurn, priceTurn } from "./transcript-parse.js";

export const BENCH_SCHEMA = 1;
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** One step of a run: a prompt given inline (`--prompt`) or the path of a file (`--prompt-file`). */
export interface BenchStep {
  readonly kind: "text" | "file";
  readonly value: string;
  readonly model?: string; // this step's --model instead of the run's (the /spec arm plans on opus)
}

export interface BenchRunArgs {
  readonly kind: "run";
  readonly name: string;
  readonly label: string;
  readonly steps: ReadonlyArray<BenchStep>; // in the order given; each one a new session
  readonly until: string | null; // repeat the last step while this command exits ≠ 0
  readonly maxSteps: number; // steps per run at most, with --until
  readonly nextPrompt?: string; // with --until: each repeated step's prompt is this command's stdout
  readonly runs: number;
  readonly warmup: number;
  readonly model: string | null;
  readonly budget: number;
  readonly check: string | null;
  readonly claude: string;
  readonly env: Readonly<Record<string, string>>;
  readonly inPlace: boolean;
  readonly claudeArgs: ReadonlyArray<string>;
  readonly baseline: string | null; // repeat this label's recipe, then compare against it
  readonly given: ReadonlyArray<string>; // flags typed on the command line ("--" for claude args)
}

/** What a label ran, saved with it so a later `--baseline` run repeats it exactly. */
export interface BenchRecipe {
  readonly steps: ReadonlyArray<string>; // prompt texts (files already read)
  readonly stepModels?: ReadonlyArray<string | null>; // only when a step has its own model
  readonly until: string | null;
  readonly maxSteps: number;
  readonly nextPrompt?: string;
  readonly runs: number;
  readonly warmup: number;
  readonly model: string | null;
  readonly budget: number;
  readonly check: string | null;
  readonly env: Readonly<Record<string, string>>;
  readonly inPlace: boolean;
  readonly claudeArgs: ReadonlyArray<string>;
}

export interface BenchCompareArgs {
  readonly kind: "compare";
  readonly name: string;
  readonly a: string | null;
  readonly b: string | null;
  readonly json: boolean;
}

export type BenchArm = "direct" | "spec";

/** `bench suite`: the shipped graded tasks on the shipped fixture repo, each in a direct and a /spec arm. */
export interface BenchSuiteArgs {
  readonly kind: "suite";
  readonly name: string;
  readonly label: string;
  readonly cases: ReadonlyArray<string>; // empty: every case
  readonly arms: ReadonlyArray<BenchArm>; // direct only unless --arm says so
  readonly baseline: string; // the label the curve compares the others with
  readonly runs: number;
  readonly model: string;
  readonly planModel: string; // the /spec arm's plan step (the skill plans on opus or fable only)
  readonly budget: number;
  readonly maxSteps: number;
  readonly claude: string;
  readonly env: Readonly<Record<string, string>>;
  readonly claudeArgs: ReadonlyArray<string>;
}

export interface BenchCurveArgs {
  readonly kind: "curve";
  readonly name: string;
  readonly format: "text" | "json" | "mermaid";
  readonly baseline: string;
}

export type BenchArgs = BenchRunArgs | BenchCompareArgs | BenchSuiteArgs | BenchCurveArgs;

const SUITE_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

function parseSuiteArgs(name: string, rest: ReadonlyArray<string>): BenchSuiteArgs | string {
  let label = "base";
  let baseline = "base";
  const cases: Array<string> = [];
  const arms: Array<BenchArm> = [];
  let runs = 2;
  let model = "sonnet";
  let planModel = "opus";
  let budget = 3;
  let maxSteps = 8;
  let claude = "claude";
  const env: Record<string, string> = {};
  // headless runs cannot answer a permission prompt; the tasks are ours, in a throwaway fixture
  let claudeArgs: ReadonlyArray<string> = ["--permission-mode", "bypassPermissions"];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    const value = (): string => rest[++i] ?? "";
    if (arg === "--") {
      claudeArgs = rest.slice(i + 1);
      break;
    } else if (arg === "--label") label = value();
    else if (arg === "--baseline") baseline = value();
    else if (arg === "--case") cases.push(value());
    else if (arg === "--arm") {
      const arm = value();
      if (arm !== "direct" && arm !== "spec") return "--arm needs direct or spec";
      arms.push(arm);
    } else if (arg === "--model") model = value();
    else if (arg === "--plan-model") planModel = value();
    else if (arg === "--claude") claude = value();
    else if (arg === "--runs" || arg === "--max-steps") {
      const n = Number(value());
      if (!Number.isInteger(n) || n < 1 || n > 20)
        return `${arg} needs a whole number from 1 to 20`;
      if (arg === "--runs") runs = n;
      else maxSteps = n;
    } else if (arg === "--budget") {
      const n = Number(value());
      if (!Number.isFinite(n) || n <= 0) return "--budget needs a $ amount above 0";
      budget = n;
    } else if (arg === "--env") {
      const pair = value();
      const eq = pair.indexOf("=");
      if (eq < 1) return "--env needs NAME=value";
      env[pair.slice(0, eq)] = pair.slice(eq + 1);
    } else return `Unknown bench suite argument: ${arg}`;
  }
  if (!SUITE_NAME_RE.test(name)) {
    return "bench suite needs a name: lowercase letters, digits, _ - (up to 48, no dot)";
  }
  if (!SUITE_NAME_RE.test(label) || !SUITE_NAME_RE.test(baseline)) {
    return "bench suite --label and --baseline: lowercase letters, digits, _ - (up to 48, no dot)";
  }
  if (cases.includes("") || model === "" || planModel === "" || claude === "") {
    return "a flag is missing its value";
  }
  return {
    kind: "suite",
    name,
    label,
    baseline,
    cases,
    arms: arms.length === 0 ? ["direct"] : [...new Set(arms)],
    runs,
    model,
    planModel,
    budget,
    maxSteps,
    claude,
    env,
    claudeArgs,
  };
}

/** Strict parse of `bench run …` / `bench compare …`; an error message on anything unknown. */
export function parseBenchArgs(argv: ReadonlyArray<string>): BenchArgs | string {
  const [sub, name, ...rest] = argv;
  if (sub !== "run" && sub !== "compare" && sub !== "suite" && sub !== "curve") {
    return "bench needs run, compare, suite or curve";
  }
  if (name === undefined || !NAME_RE.test(name)) {
    return "bench needs a name: lowercase letters, digits, . _ - (up to 64)";
  }
  if (sub === "suite") return parseSuiteArgs(name, rest);
  if (sub === "curve") {
    let format: BenchCurveArgs["format"] = "text";
    let baseline = "base";
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i] as string;
      if (arg === "--json") format = "json";
      else if (arg === "--mermaid") format = "mermaid";
      else if (arg === "--baseline" && SUITE_NAME_RE.test(rest[i + 1] ?? ""))
        baseline = rest[++i] as string;
      else return "bench curve takes --baseline <label>, --json or --mermaid";
    }
    return { kind: "curve", name, format, baseline };
  }
  if (sub === "compare") {
    const labels: Array<string> = [];
    let json = false;
    for (const arg of rest) {
      if (arg === "--json") json = true;
      else if (arg.startsWith("-")) return `Unknown bench compare argument: ${arg}`;
      else labels.push(arg);
    }
    if (labels.length === 1 || labels.length > 2) return "bench compare takes two labels or none";
    return { kind: "compare", name, a: labels[0] ?? null, b: labels[1] ?? null, json };
  }
  let label: string | null = null;
  const steps: Array<BenchStep> = [];
  let until: string | null = null;
  let maxSteps: number | null = null;
  let nextPrompt: string | null = null;
  let runs = 3;
  let warmup = 1;
  let model: string | null = null;
  let budget = 2;
  let check: string | null = null;
  let claude = "claude";
  let inPlace = false;
  const env: Record<string, string> = {};
  let claudeArgs: ReadonlyArray<string> = [];
  let baseline: string | null = null;
  const given = new Set<string>();
  const int = (value: string | undefined, min: number, max: number): number | null => {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    const value = (): string => rest[++i] ?? "";
    given.add(arg);
    if (arg === "--") {
      claudeArgs = rest.slice(i + 1);
      break;
    } else if (arg === "--label") label = value();
    else if (arg === "--baseline") baseline = value();
    else if (arg === "--prompt" || arg === "--prompt-file") {
      const step = value();
      if (step === "") return `${arg} needs a value`;
      steps.push({ kind: arg === "--prompt" ? "text" : "file", value: step });
    } else if (arg === "--until") until = value();
    else if (arg === "--next-prompt") nextPrompt = value();
    else if (arg === "--model") model = value();
    else if (arg === "--check") check = value();
    else if (arg === "--claude") claude = value();
    else if (arg === "--in-place") inPlace = true;
    else if (arg === "--runs") {
      const n = int(value(), 1, 20);
      if (n === null) return "--runs needs a whole number from 1 to 20";
      runs = n;
    } else if (arg === "--max-steps") {
      maxSteps = int(value(), 1, 50);
      if (maxSteps === null) return "--max-steps needs a whole number from 1 to 50";
    } else if (arg === "--warmup") {
      const n = int(value(), 0, 5);
      if (n === null) return "--warmup needs a whole number from 0 to 5";
      warmup = n;
    } else if (arg === "--budget") {
      const n = Number(value());
      if (!Number.isFinite(n) || n <= 0) return "--budget needs a $ amount above 0";
      budget = n;
    } else if (arg === "--env") {
      const pair = value();
      const eq = pair.indexOf("=");
      if (eq < 1) return "--env needs NAME=value";
      env[pair.slice(0, eq)] = pair.slice(eq + 1);
    } else return `Unknown bench run argument: ${arg}`;
  }
  if (label === null || !NAME_RE.test(label)) {
    return "bench run needs --label: lowercase letters, digits, . _ - (up to 64)";
  }
  if (baseline !== null && !NAME_RE.test(baseline)) {
    return "--baseline needs a label: lowercase letters, digits, . _ - (up to 64)";
  }
  if (baseline === label) return "--baseline must name another label than --label";
  if (steps.length === 0 && baseline === null) {
    return "bench run needs --prompt <text> or --prompt-file <path> (repeat for steps), or --baseline <label>";
  }
  if (maxSteps !== null && until === null) return "--max-steps needs --until";
  if (nextPrompt !== null && until === null) return "--next-prompt needs --until";
  if (model === "" || check === "" || claude === "" || until === "" || nextPrompt === "") {
    return "a flag is missing its value";
  }
  return {
    kind: "run",
    name,
    label,
    steps,
    until,
    maxSteps: maxSteps ?? 10,
    ...(nextPrompt === null ? {} : { nextPrompt }),
    runs,
    warmup,
    model,
    budget,
    check,
    claude,
    env,
    inPlace,
    claudeArgs,
    baseline,
    given: [...given],
  };
}

/** The recipe a run saves with its label: what `--baseline` repeats. */
export function recipeOf(args: BenchRunArgs, prompts: ReadonlyArray<string>): BenchRecipe {
  const { until, maxSteps, runs, warmup, model, budget, check, env, inPlace, claudeArgs } = args;
  const stepModels = args.steps.map((step) => step.model ?? null);
  return {
    steps: prompts,
    ...(stepModels.some((m) => m !== null) ? { stepModels } : {}),
    until,
    maxSteps,
    ...(args.nextPrompt === undefined ? {} : { nextPrompt: args.nextPrompt }),
    runs,
    warmup,
    model,
    budget,
    check,
    env,
    inPlace,
    claudeArgs,
  };
}

const nextOf = (next: string | undefined): { nextPrompt?: string } =>
  next === undefined ? {} : { nextPrompt: next };

/**
 * `--baseline`: the baseline's recipe, with every flag typed on this command line on top. `--env`
 * adds to the baseline's env; a prompt typed here replaces its steps (and makes the labels not
 * comparable, which the verdict says).
 */
export function withBaseline(args: BenchRunArgs, recipe: BenchRecipe): BenchRunArgs {
  const typed = (flag: string): boolean => args.given.includes(flag);
  return {
    ...args,
    steps:
      args.steps.length > 0
        ? args.steps
        : recipe.steps.map((value, i) => {
            const model = recipe.stepModels?.[i] ?? null;
            return { kind: "text", value, ...(model === null ? {} : { model }) };
          }),
    until: typed("--until") ? args.until : recipe.until,
    maxSteps: typed("--max-steps") ? args.maxSteps : recipe.maxSteps,
    ...nextOf(typed("--next-prompt") ? args.nextPrompt : recipe.nextPrompt),
    runs: typed("--runs") ? args.runs : recipe.runs,
    warmup: typed("--warmup") ? args.warmup : recipe.warmup,
    model: typed("--model") ? args.model : recipe.model,
    budget: typed("--budget") ? args.budget : recipe.budget,
    check: typed("--check") ? args.check : recipe.check,
    env: { ...recipe.env, ...args.env },
    inPlace: typed("--in-place") || recipe.inPlace,
    claudeArgs: typed("--") ? args.claudeArgs : recipe.claudeArgs,
  };
}

/** What one run's transcripts show beyond the session model: context, tools, skills, compactions. */
export interface TranscriptMetrics {
  readonly usd: number;
  readonly tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  readonly byModel: Record<string, number>;
  readonly bySkill: Record<string, number>; // $ Claude Code attributed to a skill or MCP server
  readonly subagentUsd: number;
  readonly firstContext: number; // first main-thread request: system prompt, CLAUDE.md, tools, prompt
  readonly peakContext: number;
  readonly tools: Record<string, number>; // tool calls by name
  readonly toolResultChars: number; // text the tools sent back into the context
  readonly compactions: number;
  readonly unpricedTurns: number;
}

interface Block {
  readonly type?: unknown;
  readonly name?: unknown;
  readonly content?: unknown;
  readonly text?: unknown;
}

function blocks(line: string): ReadonlyArray<Block> {
  if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) return [];
  try {
    const content = (JSON.parse(line) as { message?: { content?: unknown } }).message?.content;
    return Array.isArray(content) ? (content as ReadonlyArray<Block>) : [];
  } catch {
    return [];
  }
}

function resultChars(content: unknown): number {
  if (typeof content === "string") return content.length;
  if (!Array.isArray(content)) return 0;
  let chars = 0;
  for (const part of content as ReadonlyArray<Block>) {
    if (typeof part.text === "string") chars += part.text.length;
  }
  return chars;
}

const add = (into: Record<string, number>, key: string, value: number): void => {
  into[key] = (into[key] ?? 0) + value;
};

/** Reads every line of a run's transcripts (`scope` "main" or "subagent…") into its metrics. */
export function transcriptMetrics(
  files: ReadonlyArray<{ readonly scope: string; readonly lines: ReadonlyArray<string> }>,
): TranscriptMetrics {
  const seen = new Set<string>();
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const byModel: Record<string, number> = {};
  const bySkill: Record<string, number> = {};
  const tools: Record<string, number> = {};
  let usd = 0;
  let subagentUsd = 0;
  let firstContext = 0;
  let firstMs = Infinity;
  let peakContext = 0;
  let toolResultChars = 0;
  let compactions = 0;
  let unpricedTurns = 0;
  for (const { scope, lines } of files) {
    for (const line of lines) {
      for (const block of blocks(line)) {
        if (block.type === "tool_use" && typeof block.name === "string") add(tools, block.name, 1);
        if (block.type === "tool_result") toolResultChars += resultChars(block.content);
      }
      if (parseCompaction(line) !== null) compactions += 1;
      const turn = parseTurn(line);
      if (turn === null || seen.has(turn.key)) continue;
      seen.add(turn.key);
      const cost = priceTurn(turn);
      if (cost === null) unpricedTurns += 1;
      const turnUsd =
        cost === null
          ? 0
          : cost.input + cost.output + cost.cacheRead + cost.cacheWrite + cost.webSearch;
      usd += turnUsd;
      tokens.input += turn.input;
      tokens.output += turn.output;
      tokens.cacheRead += turn.cacheRead;
      tokens.cacheWrite += turn.cacheWrite5m + turn.cacheWrite1h;
      add(byModel, turn.model, turnUsd);
      const owner =
        turn.skill ?? (turn.mcpServer === undefined ? undefined : `mcp:${turn.mcpServer}`);
      if (owner !== undefined) add(bySkill, owner, turnUsd);
      if (scope !== "main") {
        subagentUsd += turnUsd;
        continue;
      }
      const context = contextTokens(turn);
      peakContext = Math.max(peakContext, context);
      const ms = Date.parse(turn.timestamp);
      if (ms < firstMs) {
        firstMs = ms;
        firstContext = context;
      }
    }
  }
  return {
    usd,
    tokens,
    byModel,
    bySkill,
    subagentUsd,
    firstContext,
    peakContext,
    tools,
    toolResultChars,
    compactions,
    unpricedTurns,
  };
}

/** The fields of `claude -p --output-format json`'s result that bench keeps. */
export interface ResultFacts {
  readonly subtype: string;
  readonly isError: boolean;
  readonly durationMs: number;
  readonly apiMs: number;
  readonly ttftMs: number | null;
  readonly turns: number;
  readonly costUsd: number; // Claude Code's own estimate
  readonly denials: number;
  readonly terminalReason: string | null;
  readonly sessionId: string | null;
}

/** The last JSON object on stdout that is a `result` message, or null. */
export function parseResult(stdout: string): ResultFacts | null {
  const lines = stdout.trim().split("\n").reverse();
  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (parsed === null || typeof parsed !== "object") continue;
    const j = parsed as Record<string, unknown>;
    if (j.type !== "result") continue;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return {
      subtype: typeof j.subtype === "string" ? j.subtype : "unknown",
      isError: j.is_error === true,
      durationMs: n(j.duration_ms),
      apiMs: n(j.duration_api_ms),
      ttftMs: typeof j.ttft_ms === "number" ? j.ttft_ms : null,
      turns: n(j.num_turns),
      costUsd: n(j.total_cost_usd),
      denials: Array.isArray(j.permission_denials) ? j.permission_denials.length : 0,
      terminalReason: typeof j.terminal_reason === "string" ? j.terminal_reason : null,
      sessionId: typeof j.session_id === "string" ? j.session_id : null,
    };
  }
  return null;
}

/** One step of a run: its own session. */
export interface BenchStepRun {
  readonly sessionId: string;
  readonly result: ResultFacts | null;
  readonly metrics: TranscriptMetrics | null;
}

const total = <T>(items: ReadonlyArray<T>, pick: (item: T) => number): number =>
  items.reduce((sum, item) => sum + pick(item), 0);

function merged<T>(
  items: ReadonlyArray<T>,
  pick: (item: T) => Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items)
    for (const [key, value] of Object.entries(pick(item))) add(out, key, value);
  return out;
}

function sumResults(results: ReadonlyArray<ResultFacts>): ResultFacts {
  const first = results[0] as ResultFacts;
  const ended = results.find((r) => r.subtype !== "success" || r.isError) ?? first;
  return {
    subtype: ended.subtype,
    isError: ended.isError,
    durationMs: total(results, (r) => r.durationMs),
    apiMs: total(results, (r) => r.apiMs),
    ttftMs: first.ttftMs,
    turns: total(results, (r) => r.turns),
    costUsd: total(results, (r) => r.costUsd),
    denials: total(results, (r) => r.denials),
    terminalReason: ended.terminalReason,
    sessionId: first.sessionId,
  };
}

function sumMetrics(all: ReadonlyArray<TranscriptMetrics>): TranscriptMetrics {
  return {
    usd: total(all, (m) => m.usd),
    tokens: {
      input: total(all, (m) => m.tokens.input),
      output: total(all, (m) => m.tokens.output),
      cacheRead: total(all, (m) => m.tokens.cacheRead),
      cacheWrite: total(all, (m) => m.tokens.cacheWrite),
    },
    byModel: merged(all, (m) => m.byModel),
    bySkill: merged(all, (m) => m.bySkill),
    subagentUsd: total(all, (m) => m.subagentUsd),
    firstContext: (all[0] as TranscriptMetrics).firstContext,
    peakContext: Math.max(...all.map((m) => m.peakContext)),
    tools: merged(all, (m) => m.tools),
    toolResultChars: total(all, (m) => m.toolResultChars),
    compactions: total(all, (m) => m.compactions),
    unpricedTurns: total(all, (m) => m.unpricedTurns),
  };
}

/**
 * A multi-step run as one: counts, time, $ and tokens add up; first context, ttft and session are step 1's;
 * peak context is the largest; the end is the first step that did not succeed. A step without a result
 * (or transcript) leaves the run without one.
 */
export function sumSteps(steps: ReadonlyArray<BenchStepRun>): {
  readonly result: ResultFacts | null;
  readonly metrics: TranscriptMetrics | null;
} {
  const results = steps.map((step) => step.result);
  const metrics = steps.map((step) => step.metrics);
  return {
    result: results.includes(null) ? null : sumResults(results as ReadonlyArray<ResultFacts>),
    metrics: metrics.includes(null)
      ? null
      : sumMetrics(metrics as ReadonlyArray<TranscriptMetrics>),
  };
}

export interface BenchRun {
  readonly sessionId: string; // step 1's
  readonly at: string; // ISO start
  readonly warmup: boolean;
  readonly ok: boolean; // counted by compare: success, no denial, check passed, transcript found
  readonly problem: string | null;
  readonly check: { readonly command: string; readonly code: number } | null;
  readonly result: ResultFacts | null;
  readonly metrics: TranscriptMetrics | null;
  readonly steps?: ReadonlyArray<BenchStepRun>; // only when the run took more than one step
}

export interface Fingerprint {
  readonly claudeVersion: string | null;
  readonly mode: "worktree" | "in-place";
  readonly prompt: string; // hash
  readonly tree: string | null; // git tree of the working copy the runs started from
  readonly args: ReadonlyArray<string>;
  readonly env: Readonly<Record<string, string>>;
  readonly files: Readonly<Record<string, string>>; // config path → content hash ("none" when absent)
}

export interface BenchLabel {
  readonly schemaVersion: number;
  readonly name: string;
  readonly label: string;
  readonly createdAt: string;
  readonly prompt: string;
  readonly fingerprint: Fingerprint;
  readonly runs: ReadonlyArray<BenchRun>;
  readonly recipe?: BenchRecipe; // absent in labels saved before --baseline
}

/** Why a finished run does not count, or null when it does. */
export function runProblem(
  result: ResultFacts | null,
  metrics: TranscriptMetrics | null,
  check: { readonly code: number } | null,
  until: { readonly met: boolean; readonly steps: number } | null = null,
): string | null {
  if (result === null) return "no result JSON on stdout";
  if (result.subtype !== "success") return `ended with ${result.subtype}`;
  if (result.isError) return `ended with an error (${result.terminalReason ?? "no reason given"})`;
  if (result.denials > 0) return `${String(result.denials)} permission denial(s)`;
  if (metrics === null) return "no transcript for the session";
  if (until !== null && !until.met) return `until not met after ${String(until.steps)} steps`;
  if (check !== null && check.code !== 0) return `check failed (exit ${String(check.code)})`;
  return null;
}

export function median(values: ReadonlyArray<number>): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

interface MetricDef {
  readonly key: string;
  readonly label: string;
  readonly unit: "usd" | "tokens" | "ms" | "count" | "chars";
  readonly pick: (run: BenchRun) => number;
}

const toolCalls = (run: BenchRun): number =>
  Object.values(run.metrics?.tools ?? {}).reduce((sum, n) => sum + n, 0);

export const METRICS: ReadonlyArray<MetricDef> = [
  { key: "usd", label: "$ (cc-spend)", unit: "usd", pick: (r) => r.metrics?.usd ?? 0 },
  { key: "ccUsd", label: "$ (Claude Code)", unit: "usd", pick: (r) => r.result?.costUsd ?? 0 },
  {
    key: "subagentUsd",
    label: "$ subagents",
    unit: "usd",
    pick: (r) => r.metrics?.subagentUsd ?? 0,
  },
  {
    key: "contextSent",
    label: "context sent tok",
    unit: "tokens",
    // input + cache read + cache write: what the requests carried, whatever the cache state was
    pick: (r) =>
      r.metrics === null
        ? 0
        : r.metrics.tokens.input + r.metrics.tokens.cacheRead + r.metrics.tokens.cacheWrite,
  },
  { key: "input", label: "input tok", unit: "tokens", pick: (r) => r.metrics?.tokens.input ?? 0 },
  {
    key: "output",
    label: "output tok",
    unit: "tokens",
    pick: (r) => r.metrics?.tokens.output ?? 0,
  },
  {
    key: "cacheRead",
    label: "cache read tok",
    unit: "tokens",
    pick: (r) => r.metrics?.tokens.cacheRead ?? 0,
  },
  {
    key: "cacheWrite",
    label: "cache write tok",
    unit: "tokens",
    pick: (r) => r.metrics?.tokens.cacheWrite ?? 0,
  },
  {
    key: "firstContext",
    label: "first context",
    unit: "tokens",
    pick: (r) => r.metrics?.firstContext ?? 0,
  },
  {
    key: "peakContext",
    label: "peak context",
    unit: "tokens",
    pick: (r) => r.metrics?.peakContext ?? 0,
  },
  { key: "turns", label: "turns", unit: "count", pick: (r) => r.result?.turns ?? 0 },
  { key: "toolCalls", label: "tool calls", unit: "count", pick: toolCalls },
  {
    key: "toolResultChars",
    label: "tool output",
    unit: "chars",
    pick: (r) => r.metrics?.toolResultChars ?? 0,
  },
  {
    key: "compactions",
    label: "compactions",
    unit: "count",
    pick: (r) => r.metrics?.compactions ?? 0,
  },
  { key: "durationMs", label: "wall time", unit: "ms", pick: (r) => r.result?.durationMs ?? 0 },
  { key: "apiMs", label: "API time", unit: "ms", pick: (r) => r.result?.apiMs ?? 0 },
];

export interface MetricRow {
  readonly key: string;
  readonly label: string;
  readonly unit: MetricDef["unit"];
  readonly a: number;
  readonly b: number;
  readonly delta: number;
  readonly pct: number | null; // null when a is 0
}

export type Verdict = "less" | "more" | "noise" | "not-comparable" | "no-runs";

/** One label in a comparison: its counted and dropped runs, and what ran them. */
export interface Side {
  readonly label: string;
  readonly counted: number;
  readonly dropped: number;
  readonly claude: string | null;
  readonly models: ReadonlyArray<string>;
}

export interface Comparison {
  readonly name: string;
  readonly a: Side;
  readonly b: Side;
  readonly rows: ReadonlyArray<MetricRow>;
  readonly tools: ReadonlyArray<MetricRow>; // median calls per tool, largest first
  readonly skills: ReadonlyArray<MetricRow>; // median $ per skill / MCP server
  readonly changed: ReadonlyArray<string>; // fingerprint entries that differ
  readonly verdict: Verdict;
  readonly why: string;
}

/** Fingerprint entries whose values differ between two labels, as readable names. */
// Variables that tie a process to the Claude Code session that started it. A bench started from inside a
// session must not hand them on (the run is a session of its own), and they are no part of the setup.
export const SESSION_VARS: ReadonlyArray<string> = [
  "CLAUDE_PID",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_CHILD_NOTES_DIR",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
];

/** The models some runs billed, sorted, `claude-` cut. */
export const modelsOf = (
  byModel: ReadonlyArray<Readonly<Record<string, number>>>,
): ReadonlyArray<string> =>
  [...new Set(byModel.flatMap((m) => Object.keys(m)))].sort().map((m) => m.replace(/^claude-/, ""));

export function fingerprintDiff(
  a: Fingerprint,
  b: Fingerprint,
  repoFiles: ReadonlyArray<string> = [],
): ReadonlyArray<string> {
  const out: Array<string> = [];
  if (a.prompt !== b.prompt) out.push("prompt");
  if (a.claudeVersion !== b.claudeVersion) {
    out.push(`claude ${a.claudeVersion ?? "?"} → ${b.claudeVersion ?? "?"}`);
  }
  if (a.mode !== b.mode) out.push(`mode ${a.mode} → ${b.mode}`);
  if (a.tree !== b.tree) {
    const shown = repoFiles.slice(0, 5).join(", ");
    const more = repoFiles.length > 5 ? ` +${String(repoFiles.length - 5)}` : "";
    out.push(repoFiles.length === 0 ? "repo files" : `repo files (${shown}${more})`);
  }
  if (a.args.join("\u0000") !== b.args.join("\u0000")) {
    out.push(`claude args: ${a.args.join(" ") || "(none)"} → ${b.args.join(" ") || "(none)"}`);
  }
  const envKeys = [...new Set([...Object.keys(a.env), ...Object.keys(b.env)])];
  for (const key of envKeys.filter((k) => !SESSION_VARS.includes(k)).sort()) {
    const from = a.env[key] ?? "(unset)";
    const to = b.env[key] ?? "(unset)";
    if (from !== to) out.push(`env ${key}: ${from} → ${to}`);
  }
  for (const key of [...new Set([...Object.keys(a.files), ...Object.keys(b.files)])].sort()) {
    if (a.files[key] !== b.files[key]) out.push(key);
  }
  return out;
}

function rowsFor(
  a: ReadonlyArray<BenchRun>,
  b: ReadonlyArray<BenchRun>,
  keys: ReadonlyArray<string>,
  pick: (run: BenchRun, key: string) => number,
  unit: MetricDef["unit"],
): Array<MetricRow> {
  return keys.map((key) => {
    const ma = median(a.map((run) => pick(run, key)));
    const mb = median(b.map((run) => pick(run, key)));
    return {
      key,
      label: key,
      unit,
      a: ma,
      b: mb,
      delta: mb - ma,
      pct: ma === 0 ? null : (mb - ma) / ma,
    };
  });
}

/**
 * Compare label b against baseline a on the runs that count. Verdict on $ (cc-spend): beyond the noise when
 * the medians differ by more than half the two labels' run spreads (max − min) together.
 * ponytail: a crude noise test; a rank test (Mann-Whitney) needs more runs than people will pay for.
 */
export function compareLabels(
  a: BenchLabel,
  b: BenchLabel,
  repoFiles: ReadonlyArray<string> = [],
): Comparison {
  const counted = (label: BenchLabel): ReadonlyArray<BenchRun> =>
    label.runs.filter((run) => !run.warmup && run.ok);
  const dropped = (label: BenchLabel): number =>
    label.runs.filter((run) => !run.warmup && !run.ok).length;
  const ra = counted(a);
  const rb = counted(b);
  const side = (label: BenchLabel, runs: ReadonlyArray<BenchRun>): Side => ({
    label: label.label,
    counted: runs.length,
    dropped: dropped(label),
    claude: label.fingerprint.claudeVersion,
    models: modelsOf(runs.flatMap((run) => (run.metrics === null ? [] : [run.metrics.byModel]))),
  });
  const changed = fingerprintDiff(a.fingerprint, b.fingerprint, repoFiles);
  const head = {
    name: a.name,
    a: side(a, ra),
    b: side(b, rb),
    changed,
  };
  if (ra.length === 0 || rb.length === 0) {
    return {
      ...head,
      rows: [],
      tools: [],
      skills: [],
      verdict: "no-runs",
      why: "a label has no run that counts",
    };
  }
  const rows = METRICS.map((def) => {
    const ma = median(ra.map(def.pick));
    const mb = median(rb.map(def.pick));
    return {
      key: def.key,
      label: def.label,
      unit: def.unit,
      a: ma,
      b: mb,
      delta: mb - ma,
      pct: ma === 0 ? null : (mb - ma) / ma,
    };
  });
  const toolNames = [
    ...new Set([...ra, ...rb].flatMap((run) => Object.keys(run.metrics?.tools ?? {}))),
  ];
  const tools = rowsFor(
    ra,
    rb,
    toolNames,
    (run, key) => run.metrics?.tools[key] ?? 0,
    "count",
  ).sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b) || x.key.localeCompare(y.key));
  const skillNames = [
    ...new Set([...ra, ...rb].flatMap((run) => Object.keys(run.metrics?.bySkill ?? {}))),
  ];
  const skills = rowsFor(
    ra,
    rb,
    skillNames,
    (run, key) => run.metrics?.bySkill[key] ?? 0,
    "usd",
  ).sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b) || x.key.localeCompare(y.key));
  if (a.fingerprint.prompt !== b.fingerprint.prompt) {
    return { ...head, rows, tools, skills, verdict: "not-comparable", why: "the prompts differ" };
  }
  const usd = rows[0] as MetricRow;
  const spread = (runs: ReadonlyArray<BenchRun>): number => {
    const values = runs.map((run) => run.metrics?.usd ?? 0);
    return Math.max(...values) - Math.min(...values);
  };
  const noise = (spread(ra) + spread(rb)) / 2;
  const pct = usd.pct === null ? "" : ` (${signedPct(usd.pct)})`;
  if (Math.abs(usd.delta) <= noise) {
    return {
      ...head,
      rows,
      tools,
      skills,
      verdict: "noise",
      why: `$ moved ${signedUsd(usd.delta)}${pct}, inside the runs' spread ±${usdText(noise / 2)}`,
    };
  }
  const single = ra.length === 1 || rb.length === 1 ? "; one run per label shows no spread" : "";
  return {
    ...head,
    rows,
    tools,
    skills,
    verdict: usd.delta < 0 ? "less" : "more",
    why: `$ ${signedUsd(usd.delta)}${pct}${single}`,
  };
}

function usdText(value: number): string {
  return `$${Math.abs(value).toFixed(Math.abs(value) >= 10 ? 2 : 4)}`;
}
const signedUsd = (value: number): string => `${value < 0 ? "−" : "+"}${usdText(value)}`;
const signedPct = (value: number): string =>
  `${value < 0 ? "−" : "+"}${Math.abs(value * 100).toFixed(Math.abs(value) < 0.1 ? 1 : 0)}%`;

function plain(value: number, unit: MetricDef["unit"]): string {
  if (unit === "usd") return usdText(value);
  if (unit === "ms") return `${(value / 1000).toFixed(1)}s`;
  if (unit === "tokens" || unit === "chars") {
    return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value));
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function signed(value: number, unit: MetricDef["unit"]): string {
  if (value === 0) return "0";
  return `${value < 0 ? "−" : "+"}${plain(Math.abs(value), unit)}`;
}

const VERDICT_TEXT: Record<Verdict, string> = {
  less: "consumes less",
  more: "consumes more",
  noise: "no clear change",
  "not-comparable": "not comparable",
  "no-runs": "nothing to compare",
};

/** `bench compare`: one table of medians, tools and skills, what changed, and the verdict. */
export function renderComparison(c: Comparison): ReadonlyArray<string> {
  const runs = (side: Comparison["a"]): string =>
    `${side.label} (${String(side.counted)} run${side.counted === 1 ? "" : "s"}${
      side.dropped > 0 ? `, ${String(side.dropped)} dropped` : ""
    })`;
  const ranOn = (side: Side): string =>
    `${side.label} on claude ${side.claude ?? "?"}, ${side.models.join(" + ") || "no model"}`;
  const lines = [
    `bench ${c.name}: ${runs(c.a)} → ${runs(c.b)}`,
    `ran: ${ranOn(c.a)} · ${ranOn(c.b)}`,
    "",
  ];
  const table = (title: string, rows: ReadonlyArray<MetricRow>): void => {
    if (rows.length === 0) return;
    const cells = rows.map((row) => [
      row.label,
      plain(row.a, row.unit),
      plain(row.b, row.unit),
      signed(row.delta, row.unit),
      row.pct === null || row.delta === 0 ? "" : signedPct(row.pct),
    ]);
    const head = [title, c.a.label, c.b.label, "Δ", "Δ%"];
    const widths = head.map((h, i) =>
      Math.max(h.length, ...cells.map((cell) => (cell[i] as string).length)),
    );
    const fmt = (cell: ReadonlyArray<string>): string =>
      cell
        .map((text, i) =>
          i === 0 ? text.padEnd(widths[i] as number) : text.padStart(widths[i] as number),
        )
        .join("  ")
        .trimEnd();
    lines.push(fmt(head), ...cells.map(fmt), "");
  };
  table("metric (median)", c.rows);
  table("tool calls", c.tools.slice(0, 10));
  table("$ by skill / MCP", c.skills.slice(0, 10));
  lines.push(
    c.changed.length === 0
      ? "changed: nothing recorded (same prompt, repo files, config files, env, args)"
      : `changed: ${c.changed.join(" · ")}`,
  );
  lines.push(`verdict: ${VERDICT_TEXT[c.verdict]}: ${c.why}`);
  lines.push("API-equivalent estimate, not a bill.");
  return lines;
}
