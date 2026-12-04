import { describe, expect, it } from "vitest";

import {
  type BenchLabel,
  type BenchRecipe,
  type BenchRun,
  type BenchRunArgs,
  compareLabels,
  type Fingerprint,
  fingerprintDiff,
  median,
  parseBenchArgs,
  parseResult,
  recipeOf,
  renderComparison,
  runProblem,
  sumSteps,
  type TranscriptMetrics,
  transcriptMetrics,
  withBaseline,
} from "./bench.js";

const T0 = Date.parse("2026-11-26T10:00:00.000Z");

function turn(
  id: string,
  seconds: number,
  usage: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    type: "assistant",
    requestId: `r-${id}`,
    sessionId: "s1",
    timestamp: new Date(T0 + seconds * 1000).toISOString(),
    message: {
      id: `m-${id}`,
      model: "claude-haiku-5-5",
      usage: { input_tokens: 10, output_tokens: 100, ...usage },
      content: [{ type: "tool_use", name: "Read" }],
    },
    ...extra,
  });
}

const toolResult = (content: unknown): string =>
  JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content }] } });

describe("parseBenchArgs", () => {
  it("run: defaults, every flag, and the claude args after --", () => {
    expect(parseBenchArgs(["run", "spec", "--label", "base", "--prompt", "hi"])).toEqual({
      kind: "run",
      name: "spec",
      label: "base",
      steps: [{ kind: "text", value: "hi" }],
      until: null,
      maxSteps: 10,
      runs: 3,
      warmup: 1,
      model: null,
      budget: 2,
      check: null,
      claude: "claude",
      env: {},
      inPlace: false,
      claudeArgs: [],
      baseline: null,
      given: ["--label", "--prompt"],
    });
    expect(
      parseBenchArgs([
        "run",
        "spec",
        "--label",
        "new",
        "--prompt-file",
        "p.md",
        "--prompt",
        "go on",
        "--prompt-file",
        "q.md",
        "--until",
        "pnpm test",
        "--max-steps",
        "4",
        "--runs",
        "5",
        "--warmup",
        "0",
        "--model",
        "haiku",
        "--budget",
        "0.5",
        "--check",
        "pnpm test",
        "--claude",
        "/bin/claude",
        "--env",
        "A=b=c",
        "--in-place",
        "--",
        "--dangerously-skip-permissions",
        "--label",
      ]),
    ).toMatchObject({
      steps: [
        { kind: "file", value: "p.md" },
        { kind: "text", value: "go on" },
        { kind: "file", value: "q.md" },
      ],
      until: "pnpm test",
      maxSteps: 4,
      runs: 5,
      warmup: 0,
      model: "haiku",
      budget: 0.5,
      check: "pnpm test",
      claude: "/bin/claude",
      env: { A: "b=c" },
      inPlace: true,
      claudeArgs: ["--dangerously-skip-permissions", "--label"],
    });
  });

  it("run: every error", () => {
    const run = (...rest: Array<string>): unknown => parseBenchArgs(["run", "spec", ...rest]);
    expect(parseBenchArgs([])).toBe("bench needs run, compare, suite or curve");
    expect(parseBenchArgs(["run"])).toMatch(/needs a name/);
    expect(parseBenchArgs(["run", "Bad Name"])).toMatch(/needs a name/);
    expect(run("--prompt", "x")).toMatch(/needs --label/);
    expect(run("--label", "UP", "--prompt", "x")).toMatch(/needs --label/);
    expect(run("--label", "a")).toBe(
      "bench run needs --prompt <text> or --prompt-file <path> (repeat for steps), or --baseline <label>",
    );
    expect(run("--label", "a", "--baseline", "Bad")).toMatch(/--baseline needs a label/);
    expect(run("--label", "a", "--baseline", "a")).toBe(
      "--baseline must name another label than --label",
    );
    expect(run("--label", "a", "--prompt", "")).toBe("--prompt needs a value");
    expect(run("--label", "a", "--prompt", "x", "--prompt-file")).toBe(
      "--prompt-file needs a value",
    );
    expect(run("--label", "a", "--prompt", "x", "--max-steps", "3")).toBe(
      "--max-steps needs --until",
    );
    for (const bad of ["0", "51", "2.5"]) {
      expect(run("--label", "a", "--prompt", "x", "--until", "t", "--max-steps", bad)).toMatch(
        /--max-steps needs a whole number/,
      );
    }
    expect(run("--label", "a", "--prompt", "x", "--until", "")).toBe("a flag is missing its value");
    expect(run("--label", "a", "--prompt", "x", "--next-prompt", "r")).toBe(
      "--next-prompt needs --until",
    );
    expect(run("--label", "a", "--prompt", "x", "--until", "t", "--next-prompt", "")).toBe(
      "a flag is missing its value",
    );
    expect(
      run("--label", "a", "--prompt", "x", "--until", "t", "--next-prompt", "r"),
    ).toMatchObject({ nextPrompt: "r" });
    expect(run("--label", "a", "--runs", "0")).toMatch(/--runs/);
    expect(run("--label", "a", "--runs", "1.5")).toMatch(/--runs/);
    expect(run("--label", "a", "--warmup", "9")).toMatch(/--warmup/);
    expect(run("--label", "a", "--budget", "0")).toMatch(/--budget/);
    expect(run("--label", "a", "--budget", "x")).toMatch(/--budget/);
    expect(run("--label", "a", "--env", "=x")).toMatch(/--env/);
    expect(run("--label", "a", "--env")).toMatch(/--env/);
    expect(run("--label", "a", "--prompt", "x", "--model")).toBe("a flag is missing its value");
    expect(run("--label", "a", "--prompt", "x", "--check", "")).toBe("a flag is missing its value");
    expect(run("--label", "a", "--prompt", "x", "--claude", "")).toBe(
      "a flag is missing its value",
    );
    expect(run("--wat")).toBe("Unknown bench run argument: --wat");
  });

  it("compare: none or two labels, --json", () => {
    expect(parseBenchArgs(["compare", "spec"])).toEqual({
      kind: "compare",
      name: "spec",
      a: null,
      b: null,
      json: false,
    });
    expect(parseBenchArgs(["compare", "spec", "x", "y", "--json"])).toEqual({
      kind: "compare",
      name: "spec",
      a: "x",
      b: "y",
      json: true,
    });
    expect(parseBenchArgs(["compare", "spec", "x"])).toMatch(/two labels or none/);
    expect(parseBenchArgs(["compare", "spec", "x", "y", "z"])).toMatch(/two labels or none/);
    expect(parseBenchArgs(["compare", "spec", "--x"])).toBe("Unknown bench compare argument: --x");
  });
});

describe("parseBenchArgs suite and curve", () => {
  it("suite: defaults, every flag", () => {
    expect(parseBenchArgs(["suite", "s"])).toEqual({
      kind: "suite",
      name: "s",
      label: "base",
      baseline: "base",
      cases: [],
      arms: ["direct"],
      runs: 2,
      model: "sonnet",
      planModel: "opus",
      budget: 3,
      maxSteps: 8,
      claude: "claude",
      env: {},
      claudeArgs: ["--permission-mode", "bypassPermissions"],
    });
    expect(
      parseBenchArgs([
        "suite",
        "s",
        "--label",
        "try",
        "--baseline",
        "old",
        "--case",
        "c1",
        "--case",
        "c3",
        "--arm",
        "spec",
        "--arm",
        "direct",
        "--arm",
        "spec",
        "--runs",
        "4",
        "--max-steps",
        "5",
        "--model",
        "opus",
        "--plan-model",
        "fable",
        "--budget",
        "1.5",
        "--claude",
        "/bin/c",
        "--env",
        "A=1",
        "--",
        "--x",
      ]),
    ).toEqual({
      kind: "suite",
      name: "s",
      label: "try",
      baseline: "old",
      cases: ["c1", "c3"],
      arms: ["spec", "direct"],
      runs: 4,
      model: "opus",
      planModel: "fable",
      budget: 1.5,
      maxSteps: 5,
      claude: "/bin/c",
      env: { A: "1" },
      claudeArgs: ["--x"],
    });
  });

  it("suite: every error", () => {
    const suite = (...rest: Array<string>): unknown => parseBenchArgs(["suite", "s", ...rest]);
    expect(suite("--arm", "both")).toBe("--arm needs direct or spec");
    expect(suite("--runs", "0")).toBe("--runs needs a whole number from 1 to 20");
    expect(suite("--max-steps", "21")).toBe("--max-steps needs a whole number from 1 to 20");
    expect(suite("--budget", "0")).toBe("--budget needs a $ amount above 0");
    expect(suite("--env", "=x")).toBe("--env needs NAME=value");
    expect(suite("--what")).toBe("Unknown bench suite argument: --what");
    expect(parseBenchArgs(["suite", "a.b"])).toMatch(/bench suite needs a name/);
    expect(suite("--label", "a.b")).toMatch(/--label and --baseline/);
    expect(suite("--baseline", "")).toMatch(/--label and --baseline/);
    expect(suite("--case")).toBe("a flag is missing its value");
    expect(suite("--model", "")).toBe("a flag is missing its value");
    expect(suite("--plan-model", "")).toBe("a flag is missing its value");
    expect(suite("--claude", "")).toBe("a flag is missing its value");
  });

  it("curve: formats, baseline, errors", () => {
    expect(parseBenchArgs(["curve", "s"])).toEqual({
      kind: "curve",
      name: "s",
      format: "text",
      baseline: "base",
    });
    expect(parseBenchArgs(["curve", "s", "--json", "--baseline", "old"])).toMatchObject({
      format: "json",
      baseline: "old",
    });
    expect(parseBenchArgs(["curve", "s", "--mermaid"])).toMatchObject({ format: "mermaid" });
    for (const bad of [["--x"], ["--baseline"], ["--baseline", "a.b"]]) {
      expect(parseBenchArgs(["curve", "s", ...bad])).toBe(
        "bench curve takes --baseline <label>, --json or --mermaid",
      );
    }
  });
});

describe("--baseline", () => {
  const recipe: BenchRecipe = {
    steps: ["plan", "go on"],
    until: "pnpm test",
    maxSteps: 6,
    runs: 5,
    warmup: 0,
    model: "opus",
    budget: 4,
    check: "pnpm lint",
    env: { A: "1", B: "1" },
    inPlace: false,
    claudeArgs: ["--permission-mode", "bypassPermissions"],
  };

  it("parse: no prompt needed; the typed flags are listed", () => {
    expect(
      parseBenchArgs(["run", "spec", "--label", "try", "--baseline", "base", "--model", "sonnet"]),
    ).toMatchObject({ steps: [], baseline: "base", given: ["--label", "--baseline", "--model"] });
  });

  it("withBaseline: the recipe, typed flags on top, env merged", () => {
    const typed = parseBenchArgs([
      "run",
      "spec",
      "--label",
      "try",
      "--baseline",
      "base",
      "--env",
      "B=2",
    ]) as BenchRunArgs;
    expect(withBaseline(typed, recipe)).toMatchObject({
      label: "try",
      steps: [
        { kind: "text", value: "plan" },
        { kind: "text", value: "go on" },
      ],
      until: "pnpm test",
      maxSteps: 6,
      runs: 5,
      warmup: 0,
      model: "opus",
      budget: 4,
      check: "pnpm lint",
      env: { A: "1", B: "2" },
      inPlace: false,
      claudeArgs: ["--permission-mode", "bypassPermissions"],
    });
    const all = parseBenchArgs([
      "run",
      "spec",
      "--label",
      "try",
      "--baseline",
      "base",
      "--prompt",
      "other",
      "--until",
      "true",
      "--next-prompt",
      "next",
      "--max-steps",
      "2",
      "--runs",
      "1",
      "--warmup",
      "2",
      "--model",
      "sonnet",
      "--budget",
      "1",
      "--check",
      "true",
      "--in-place",
      "--",
      "--x",
    ]) as BenchRunArgs;
    expect(withBaseline(all, recipe)).toMatchObject({
      steps: [{ kind: "text", value: "other" }],
      until: "true",
      nextPrompt: "next",
      maxSteps: 2,
      runs: 1,
      warmup: 2,
      model: "sonnet",
      budget: 1,
      check: "true",
      inPlace: true,
      claudeArgs: ["--x"],
    });
  });

  it("step models: kept in the recipe, given back to the steps", () => {
    const typed = parseBenchArgs(["run", "spec", "--label", "a", "--prompt", "x"]) as BenchRunArgs;
    const own = recipeOf(
      {
        ...typed,
        steps: [
          { kind: "text", value: "plan", model: "opus" },
          { kind: "text", value: "go" },
        ],
      },
      ["plan", "go"],
    );
    expect(own.stepModels).toEqual(["opus", null]);
    const again = parseBenchArgs([
      "run",
      "spec",
      "--label",
      "b",
      "--baseline",
      "a",
    ]) as BenchRunArgs;
    expect(withBaseline(again, own).steps).toEqual([
      { kind: "text", value: "plan", model: "opus" },
      { kind: "text", value: "go" },
    ]);
  });

  it("recipeOf keeps what the run used, prompts as text", () => {
    const typed = parseBenchArgs(["run", "spec", "--label", "a", "--prompt-file", "p.md"]);
    expect(recipeOf(typed as BenchRunArgs, ["from file"])).toEqual({
      steps: ["from file"],
      until: null,
      maxSteps: 10,
      runs: 3,
      warmup: 1,
      model: null,
      budget: 2,
      check: null,
      env: {},
      inPlace: false,
      claudeArgs: [],
    });
  });
});

describe("transcriptMetrics", () => {
  it("sums tokens and $, dedupes repeated lines, reads context, tools, skills, subagents, compactions", () => {
    const first = turn("1", 0, { cache_creation_input_tokens: 20_000 });
    const metrics = transcriptMetrics([
      {
        scope: "main",
        lines: [
          "garbage",
          '{"type":"assistant","message":{"content":"tool_use"}}',
          `{"tool_use": broken`,
          turn("2", 60, { cache_read_input_tokens: 25_000 }, { attributionSkill: "spec" }),
          first,
          first, // Claude Code repeats a line per content block
          toolResult("abcd"),
          toolResult([{ type: "text", text: "xyz" }, { type: "image" }]),
          toolResult({ odd: true }),
          JSON.stringify({
            type: "system",
            subtype: "compact_boundary",
            sessionId: "s1",
            timestamp: "x",
          }),
          turn("3", 120, {}, { attributionMcpServer: "tokensave" }),
          JSON.stringify({
            type: "assistant",
            requestId: "r-u",
            timestamp: new Date(T0).toISOString(),
            message: { id: "m-u", model: "no-such-model", usage: { input_tokens: 1 } },
          }),
        ],
      },
      { scope: "subagent:Explore", lines: [turn("4", 30, { input_tokens: 1000 })] },
    ]);
    expect(metrics.tokens).toEqual({
      input: 1031,
      output: 400,
      cacheRead: 25_000,
      cacheWrite: 20_000,
    });
    expect(metrics.firstContext).toBe(20_010);
    expect(metrics.peakContext).toBe(25_010);
    expect(metrics.tools).toEqual({ Read: 5 });
    expect(metrics.toolResultChars).toBe(7);
    expect(metrics.compactions).toBe(1);
    expect(metrics.unpricedTurns).toBe(1);
    expect(Object.keys(metrics.bySkill)).toEqual(["spec", "mcp:tokensave"]);
    expect(metrics.subagentUsd).toBeGreaterThan(0);
    expect(metrics.usd).toBeCloseTo(
      Object.values(metrics.byModel).reduce((sum, v) => sum + v, 0),
      10,
    );
  });

  it("no lines → zeros", () => {
    expect(transcriptMetrics([])).toMatchObject({
      usd: 0,
      firstContext: 0,
      peakContext: 0,
      tools: {},
    });
  });
});

describe("parseResult", () => {
  it("takes the last result line; defaults for missing fields", () => {
    const result = {
      type: "result",
      subtype: "success",
      is_error: false,
      duration_ms: 4000,
      duration_api_ms: 500,
      ttft_ms: 300,
      num_turns: 2,
      total_cost_usd: 0.01,
      permission_denials: [{}],
      terminal_reason: "completed",
      session_id: "abc",
    };
    expect(parseResult(`${JSON.stringify(result)}\nnoise\nnull\n5\n`)).toEqual({
      subtype: "success",
      isError: false,
      durationMs: 4000,
      apiMs: 500,
      ttftMs: 300,
      turns: 2,
      costUsd: 0.01,
      denials: 1,
      terminalReason: "completed",
      sessionId: "abc",
    });
    expect(
      parseResult(JSON.stringify({ type: "result", is_error: true, duration_ms: "x" })),
    ).toEqual({
      subtype: "unknown",
      isError: true,
      durationMs: 0,
      apiMs: 0,
      ttftMs: null,
      turns: 0,
      costUsd: 0,
      denials: 0,
      terminalReason: null,
      sessionId: null,
    });
    expect(parseResult('{"type":"assistant"}')).toBeNull();
    expect(parseResult("")).toBeNull();
  });
});

const okResult = parseResult(JSON.stringify({ type: "result", subtype: "success" }));
const metrics = (usd: number, over: Partial<TranscriptMetrics> = {}): TranscriptMetrics => ({
  usd,
  tokens: { input: 10, output: 100, cacheRead: 1000, cacheWrite: 500 },
  byModel: { "claude-haiku-5-5": usd },
  bySkill: {},
  subagentUsd: 0,
  firstContext: 20_000,
  peakContext: 30_000,
  tools: { Read: 2 },
  toolResultChars: 1500,
  compactions: 0,
  unpricedTurns: 0,
  ...over,
});

describe("runProblem", () => {
  it("names why a run does not count", () => {
    const m = metrics(1);
    expect(runProblem(null, m, null)).toBe("no result JSON on stdout");
    expect(
      runProblem(
        { ...(okResult as NonNullable<typeof okResult>), subtype: "error_max_budget_usd" },
        m,
        null,
      ),
    ).toBe("ended with error_max_budget_usd");
    expect(
      runProblem({ ...(okResult as NonNullable<typeof okResult>), isError: true }, m, null),
    ).toBe("ended with an error (no reason given)");
    expect(
      runProblem(
        {
          ...(okResult as NonNullable<typeof okResult>),
          isError: true,
          terminalReason: "api_error",
        },
        m,
        null,
      ),
    ).toBe("ended with an error (api_error)");
    expect(runProblem({ ...(okResult as NonNullable<typeof okResult>), denials: 2 }, m, null)).toBe(
      "2 permission denial(s)",
    );
    expect(runProblem(okResult, null, null)).toBe("no transcript for the session");
    expect(runProblem(okResult, m, { code: 3 })).toBe("check failed (exit 3)");
    expect(runProblem(okResult, m, { code: 0 })).toBeNull();
    expect(runProblem(okResult, m, { code: 0 }, { met: false, steps: 4 })).toBe(
      "until not met after 4 steps",
    );
    expect(runProblem(okResult, m, { code: 0 }, { met: true, steps: 4 })).toBeNull();
  });
});

describe("sumSteps", () => {
  const ok = okResult as NonNullable<typeof okResult>;
  const step = (
    result: typeof okResult,
    m: TranscriptMetrics | null,
    sessionId = "s",
  ): { sessionId: string; result: typeof okResult; metrics: TranscriptMetrics | null } => ({
    sessionId,
    result,
    metrics: m,
  });

  it("adds counts, time, $ and tokens; step 1's first context and ttft; the peak is the largest", () => {
    const sum = sumSteps([
      step(
        { ...ok, durationMs: 1000, apiMs: 400, ttftMs: 50, turns: 2, costUsd: 0.1, sessionId: "a" },
        metrics(1, { firstContext: 9000, peakContext: 12_000, bySkill: { spec: 0.5 } }),
      ),
      step(
        { ...ok, durationMs: 3000, apiMs: 600, ttftMs: 80, turns: 3, costUsd: 0.2, denials: 1 },
        metrics(2, {
          byModel: { "claude-opus-5-5": 2 },
          bySkill: { spec: 0.25 },
          subagentUsd: 0.5,
          firstContext: 11_000,
          peakContext: 40_000,
          tools: { Read: 1, Edit: 4 },
          compactions: 1,
          unpricedTurns: 2,
        }),
      ),
    ]);
    expect(sum.result).toEqual({
      ...ok,
      durationMs: 4000,
      apiMs: 1000,
      ttftMs: 50,
      turns: 5,
      costUsd: 0.1 + 0.2,
      denials: 1,
      sessionId: "a",
    });
    expect(sum.metrics).toEqual({
      usd: 3,
      tokens: { input: 20, output: 200, cacheRead: 2000, cacheWrite: 1000 },
      byModel: { "claude-haiku-5-5": 1, "claude-opus-5-5": 2 },
      bySkill: { spec: 0.75 },
      subagentUsd: 0.5,
      firstContext: 9000,
      peakContext: 40_000,
      tools: { Read: 3, Edit: 4 },
      toolResultChars: 3000,
      compactions: 1,
      unpricedTurns: 2,
    });
  });

  it("one step is itself; the first step that did not succeed names the end; a missing part is null", () => {
    expect(sumSteps([step(ok, metrics(1))])).toEqual({ result: ok, metrics: metrics(1) });
    const failed = sumSteps([
      step(ok, metrics(1)),
      step({ ...ok, isError: true, terminalReason: "api_error" }, metrics(1)),
      step({ ...ok, subtype: "error_max_turns" }, metrics(1)),
    ]).result;
    expect(failed).toMatchObject({
      subtype: "success",
      isError: true,
      terminalReason: "api_error",
    });
    expect(sumSteps([step(ok, metrics(1)), step(null, metrics(1))])).toEqual({
      result: null,
      metrics: metrics(2, {
        tokens: { input: 20, output: 200, cacheRead: 2000, cacheWrite: 1000 },
        byModel: { "claude-haiku-5-5": 2 },
        tools: { Read: 4 },
        toolResultChars: 3000,
      }),
    });
    expect(sumSteps([step(ok, null), step(ok, metrics(1))]).metrics).toBeNull();
  });
});

it("median: odd and even", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 3, 2])).toBe(2.5);
});

const fp = (over: Partial<Fingerprint> = {}): Fingerprint => ({
  claudeVersion: "2.1.331",
  mode: "worktree",
  prompt: "p1",
  tree: "t1",
  args: ["--model", "haiku"],
  env: { ENABLE_TOOL_SEARCH: "true" },
  files: { "~/.claude/skills": "h1" },
  ...over,
});

const run = (usd: number, over: Partial<BenchRun> = {}): BenchRun => ({
  sessionId: "s",
  at: "2026-11-26T10:00:00.000Z",
  warmup: false,
  ok: true,
  problem: null,
  check: null,
  result: {
    ...(okResult as NonNullable<typeof okResult>),
    durationMs: 2000,
    apiMs: 1000,
    turns: 1,
    costUsd: usd,
  },
  metrics: metrics(usd),
  ...over,
});

const label = (name: string, runs: ReadonlyArray<BenchRun>, f: Fingerprint = fp()): BenchLabel => ({
  schemaVersion: 1,
  name: "spec",
  label: name,
  createdAt: "2026-11-26T10:00:00.000Z",
  prompt: "hi",
  fingerprint: f,
  runs,
});

describe("fingerprintDiff", () => {
  it("names every entry that differs", () => {
    expect(fingerprintDiff(fp(), fp())).toEqual([]);
    expect(
      fingerprintDiff(
        fp(),
        fp({
          prompt: "p2",
          claudeVersion: null,
          mode: "in-place",
          tree: "t2",
          args: [],
          env: { ENABLE_TOOL_SEARCH: "false", X_NEW: "1" },
          files: { "~/.claude/skills": "h2" },
        }),
        ["a", "b", "c", "d", "e", "f", "g"],
      ),
    ).toEqual([
      "prompt",
      "claude 2.1.331 → ?",
      "mode worktree → in-place",
      "repo files (a, b, c, d, e +2)",
      "claude args: --model haiku → (none)",
      "env ENABLE_TOOL_SEARCH: true → false",
      "env X_NEW: (unset) → 1",
      "~/.claude/skills",
    ]);
    expect(
      fingerprintDiff(fp({ claudeVersion: null, args: [] }), fp({ tree: "t2", env: {} }), [
        "CLAUDE.md",
      ]),
    ).toEqual([
      "claude ? → 2.1.331",
      "repo files (CLAUDE.md)",
      "claude args: (none) → --model haiku",
      "env ENABLE_TOOL_SEARCH: true → (unset)",
    ]);
    expect(fingerprintDiff(fp(), fp({ tree: "t2" }))).toEqual(["repo files"]);
  });
});

describe("compareLabels", () => {
  it("less: medians, tools and skills sorted, warm-ups and dropped runs left out", () => {
    const a = label("base", [
      run(9, { warmup: true }),
      run(1, { metrics: metrics(1, { tools: { Read: 4, Grep: 1 }, bySkill: { spec: 0.5 } }) }),
      run(1.1, { metrics: metrics(1.1, { tools: { Read: 4, Grep: 1 }, bySkill: { spec: 0.5 } }) }),
      run(5, { ok: false, problem: "x" }),
    ]);
    const b = label(
      "skill",
      [
        run(0.5, {
          metrics: metrics(0.5, {
            tools: { Read: 1, Bash: 1, Grep: 1 },
            bySkill: { spec: 0.1, c: 0.1, b: 0.1 },
          }),
        }),
        run(0.52, {
          metrics: metrics(0.52, {
            tools: { Read: 1, Bash: 1, Grep: 1 },
            bySkill: { spec: 0.1, c: 0.1, b: 0.1 },
          }),
        }),
      ],
      fp({ files: { "~/.claude/skills": "h2" } }),
    );
    const c = compareLabels(a, b);
    expect(c.verdict).toBe("less");
    expect(c.a).toEqual({
      label: "base",
      counted: 2,
      dropped: 1,
      claude: "2.1.331",
      models: ["haiku-5-5"],
    });
    expect(c.rows[0]).toMatchObject({ key: "usd", a: 1.05, b: 0.51 });
    expect(c.tools.map((row) => row.key)).toEqual(["Read", "Bash", "Grep"]);
    expect(c.skills.map((row) => row.key)).toEqual(["spec", "b", "c"]);
    expect(c.changed).toEqual(["~/.claude/skills"]);
    expect(c.why).toBe("$ −$0.5400 (−51%)");
    const text = renderComparison(c).join("\n");
    expect(text).toContain("bench spec: base (2 runs, 1 dropped) → skill (2 runs)");
    expect(text).toContain(
      "ran: base on claude 2.1.331, haiku-5-5 · skill on claude 2.1.331, haiku-5-5",
    );
    expect(text).toContain("verdict: consumes less: $ −$0.5400 (−51%)");
    expect(text).toContain("changed: ~/.claude/skills");
    expect(text).toMatch(/tool calls +base +skill/);
    expect(text).toMatch(/\$ by skill \/ MCP/);
  });

  it("more with one run each; noise inside the spread; prompts differ; no runs", () => {
    const one = compareLabels(label("a", [run(1)]), label("b", [run(12)]));
    expect(one.verdict).toBe("more");
    expect(one.why).toBe("$ +$11.00 (+1100%); one run per label shows no spread");
    const text = renderComparison(one).join("\n");
    expect(text).toContain("a (1 run) → b (1 run)");
    expect(text).toContain("changed: nothing recorded");
    expect(text).not.toContain("$ by skill");

    const noise = compareLabels(label("a", [run(1), run(2)]), label("b", [run(1.5), run(1.6)]));
    expect(noise.verdict).toBe("noise");
    expect(noise.why).toBe("$ moved +$0.0500 (+3.3%), inside the runs' spread ±$0.2750");

    const zero = compareLabels(
      label("a", [
        run(0, { metrics: metrics(0, { tools: {} }) }),
        run(0, { metrics: null, result: null }),
      ]),
      label("b", [run(0, { metrics: metrics(0, { tools: {} }) })]),
    );
    expect(zero.verdict).toBe("noise");
    expect(zero.rows[0]?.pct).toBeNull();
    expect(renderComparison(zero).join("\n")).toContain("$ moved +$0.0000, inside");

    const prompts = compareLabels(label("a", [run(1)]), label("b", [run(1)], fp({ prompt: "p2" })));
    expect(prompts).toMatchObject({ verdict: "not-comparable", why: "the prompts differ" });

    const none = compareLabels(label("a", []), label("b", [run(1)]));
    expect(none).toMatchObject({ verdict: "no-runs", rows: [] });
    const unknown = compareLabels(
      label("a", [], fp({ claudeVersion: null })),
      label("b", [run(1)]),
    );
    expect(renderComparison(unknown).join("\n")).toContain("ran: a on claude ?, no model");
    expect(renderComparison(none).join("\n")).toContain("verdict: nothing to compare");
  });

  it("formats seconds, k tokens, small numbers, and fractional medians", () => {
    const c = compareLabels(
      label("a", [run(1, { metrics: metrics(1, { compactions: 1, toolResultChars: 999 }) })]),
      label("b", [
        run(1, { metrics: metrics(1, { compactions: 1 }) }),
        run(1, { metrics: metrics(1, { compactions: 2 }) }),
      ]),
    );
    const text = renderComparison(c).join("\n");
    expect(text).toMatch(/wall time +2\.0s +2\.0s +0/);
    expect(text).toMatch(/compactions +1 +1\.5 +\+0\.5 +\+50%/);
    expect(text).toMatch(/tool output +999 +1\.5k +\+501/);
  });
});
