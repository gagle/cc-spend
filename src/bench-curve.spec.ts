import { describe, expect, it } from "vitest";

import type { BenchLabel, BenchRun } from "./bench.js";
import {
  curvePairs,
  type CurvePoint,
  curvePoints,
  mermaidCurve,
  ratio,
  renderCurve,
  type SuiteCase,
} from "./bench-curve.js";

const kase = (id: string, complexity: number): SuiteCase => ({
  id,
  complexity,
  summary: `${id} work`,
  prompt: "p",
  check: `${id}.mjs`,
});

function run(usd: number, over: Partial<BenchRun> = {}): BenchRun {
  return {
    sessionId: "s",
    at: "2026-12-03T00:00:00.000Z",
    warmup: false,
    ok: true,
    problem: null,
    check: null,
    result: { turns: 4, durationMs: 20_000 } as BenchRun["result"],
    metrics: {
      usd,
      peakContext: 30_000,
      byModel: { "claude-sonnet-5-5": usd },
    } as unknown as BenchRun["metrics"],
    ...over,
  };
}

const label = (
  name: string,
  runs: ReadonlyArray<BenchRun>,
  claudeVersion: string | null = "2.1.0",
): BenchLabel => ({ label: name, runs, fingerprint: { claudeVersion } }) as unknown as BenchLabel;

const point = (id: string, name: string, usd: number, min = usd, max = usd): CurvePoint => ({
  id,
  complexity: Number(id.slice(1)),
  summary: `${id} work`,
  label: name,
  n: 2,
  dropped: 0,
  usd,
  min,
  max,
  turns: 4,
  peak: 30_000,
  seconds: 20,
  claude: "2.1.0",
  models: name.endsWith(".spec") ? ["opus-5-5", "sonnet-5-5"] : ["sonnet-5-5"],
});

describe("curvePoints", () => {
  it("medians of counted runs; warm-ups and dropped runs left out; a label with none skipped", () => {
    const points = curvePoints([
      {
        case: kase("c1", 1),
        labels: [
          label("base.direct", [
            run(9, { warmup: true }),
            run(1),
            run(3),
            run(2, { ok: false }),
            run(5, { metrics: null }),
          ]),
          label("base.spec", [run(4, { ok: false })], null),
        ],
      },
    ]);
    expect(points).toEqual([
      {
        id: "c1",
        complexity: 1,
        summary: "c1 work",
        label: "base.direct",
        n: 2,
        dropped: 2,
        usd: 2,
        min: 1,
        max: 3,
        turns: 4,
        peak: 30_000,
        seconds: 20,
        claude: "2.1.0",
        models: ["sonnet-5-5"],
      },
    ]);
    expect(
      curvePoints([{ case: kase("c1", 1), labels: [label("x", [run(1)], null)] }])[0]?.claude,
    ).toBe("?");
  });
});

describe("ratio and pairs", () => {
  it("ratio: times and whether the ranges overlap", () => {
    expect(ratio(point("c1", "a", 1, 0.9, 1.1), point("c1", "b", 3, 2, 4))).toEqual({
      times: 3,
      proven: true,
    });
    expect(ratio(point("c1", "a", 3, 2, 4), point("c1", "b", 1, 0.5, 1.5))).toEqual({
      times: 1 / 3,
      proven: true,
    });
    expect(ratio(point("c1", "a", 1, 0.5, 2), point("c1", "b", 1.5, 1, 3)).proven).toBe(false);
  });

  it("pairs: /spec with direct of the same label, other labels with the baseline's same arm", () => {
    expect(
      curvePairs(["base.direct", "base.spec", "try.direct", "try.spec", "solo.spec"], "base"),
    ).toEqual([
      { a: "base.direct", b: "base.spec" },
      { a: "try.direct", b: "try.spec" },
      { a: "base.direct", b: "try.direct" },
      { a: "base.spec", b: "try.spec" },
      { a: "base.spec", b: "solo.spec" },
    ]);
    expect(curvePairs(["try.direct"], "base")).toEqual([]);
  });
});

describe("renderCurve", () => {
  it("table, ratios, turns and peak, chart with marks, gaps and shared spots", () => {
    const text = renderCurve(
      "s",
      [
        point("c1", "base.direct", 0.1),
        { ...point("c1", "base.spec", 0.5, 0.4, 0.6), dropped: 1 },
        point("c2", "base.direct", 0.3, 0.1, 0.9),
        point("c2", "base.spec", 0.4, 0.2, 0.5),
        point("c2", "try.direct", 1),
        point("c3", "base.direct", 1),
        point("c3", "odd", 1),
      ],
      "base",
    ).join("\n");
    expect(text).toContain("bench suite s: $ per run by task complexity");
    expect(text).toContain("$0.50 ($0.40-$0.60) n2 -1");
    expect(text).toContain("base.spec ÷ base.direct");
    expect(text).toContain("c1  5.00× · costs more · proven");
    expect(text).toContain("c2  1.33× · costs more · runs overlap");
    expect(text).toContain("try.direct ÷ base.direct");
    expect(text).toContain("c2  3.33× · costs more · proven");
    expect(text).toMatch(/c3 {2}.* -/);
    expect(text).toContain("4 · 30.0k · 20s");
    expect(text).toContain(
      "claude 2.1.0 · models: base.direct sonnet-5-5 · base.spec opus-5-5 + sonnet-5-5 · odd sonnet-5-5",
    );
    expect(text).toContain("legend: d base.direct · s base.spec · 1 odd · 2 try.direct");
    expect(text).toContain("  *"); // c3: base.direct and odd at $1
    expect(text).toContain("API-equivalent estimate, not a bill.");
    const lessText = renderCurve("s", [
      point("c1", "base.direct", 1),
      point("c1", "base.spec", 0.5),
    ]);
    expect(lessText.join("\n")).toContain("0.50× · costs less");
    expect(renderCurve("s", [point("c1", "x", 1)]).join("\n")).toContain("legend: 1 x");
  });
});

describe("mermaidCurve", () => {
  it("one line per label, cases in complexity order, 0 for a missing point", () => {
    expect(
      mermaidCurve([
        point("c2", "base.direct", 0.31),
        point("c1", "base.direct", 0.1),
        point("c2", "base.spec", 1.24),
      ]),
    ).toEqual([
      "```mermaid",
      "xychart-beta",
      '  title "Median $ per run by task complexity"',
      '  x-axis ["c1", "c2"]',
      '  y-axis "$ per run" 0 --> 1.3',
      "  line [0.10, 0.31]",
      "  line [0.00, 1.24]",
      "```",
      "Lines in order: base.direct, base.spec.",
    ]);
  });
});
