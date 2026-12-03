// `bench curve`: cost by task complexity, one series per label, from the labels a `bench suite` saved.
// Pure: points from labels, a text table, an ASCII chart and a Mermaid xychart.

import { type BenchLabel, median, modelsOf } from "./bench.js";

/** One graded task of the suite (`assets/bench/cases.json`). */
export interface SuiteCase {
  readonly id: string;
  readonly complexity: number;
  readonly summary: string;
  readonly prompt: string;
  readonly check: string; // file name under assets/bench/checks
}

/** One label's counted runs on one case, as medians. */
export interface CurvePoint {
  readonly id: string;
  readonly complexity: number;
  readonly summary: string;
  readonly label: string;
  readonly n: number; // counted runs
  readonly dropped: number;
  readonly usd: number;
  readonly min: number;
  readonly max: number;
  readonly turns: number;
  readonly peak: number; // largest single request, tokens
  readonly seconds: number; // wall time
  readonly claude: string; // Claude Code version
  readonly models: ReadonlyArray<string>; // models the counted runs billed, `claude-` cut
}

export function curvePoints(
  entries: ReadonlyArray<{ readonly case: SuiteCase; readonly labels: ReadonlyArray<BenchLabel> }>,
): ReadonlyArray<CurvePoint> {
  return entries.flatMap(({ case: c, labels }) =>
    labels.flatMap((label) => {
      const runs = label.runs.filter((run) => !run.warmup);
      const counted = runs.flatMap(({ ok, metrics, result }) =>
        ok && metrics !== null && result !== null ? [{ metrics, result }] : [],
      );
      if (counted.length === 0) return [];
      const usd = counted.map(({ metrics }) => metrics.usd);
      return [
        {
          id: c.id,
          complexity: c.complexity,
          summary: c.summary,
          label: label.label,
          n: counted.length,
          dropped: runs.length - counted.length,
          usd: median(usd),
          min: Math.min(...usd),
          max: Math.max(...usd),
          turns: median(counted.map(({ result }) => result.turns)),
          peak: median(counted.map(({ metrics }) => metrics.peakContext)),
          seconds: median(counted.map(({ result }) => result.durationMs / 1000)),
          claude: label.fingerprint.claudeVersion ?? "?",
          models: modelsOf(counted.map(({ metrics }) => metrics.byModel)),
        },
      ];
    }),
  );
}

const unique = (values: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(values)];
const labelsOf = (points: ReadonlyArray<CurvePoint>): ReadonlyArray<string> =>
  [...unique(points.map((p) => p.label))].sort();
const casesOf = (points: ReadonlyArray<CurvePoint>): ReadonlyArray<string> =>
  unique([...points].sort((a, b) => a.complexity - b.complexity).map((p) => p.id));
const usd2 = (value: number): string => `$${value.toFixed(2)}`;
const kTok = (value: number): string => `${(value / 1000).toFixed(1)}k`;

function grid(rows: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<string> {
  const widths = (rows[0] as ReadonlyArray<string>).map((_, i) =>
    Math.max(...rows.map((row) => (row[i] as string).length)),
  );
  return rows.map((row) =>
    row
      .map((cell, i) =>
        i < 2 ? cell.padEnd(widths[i] as number) : cell.padStart(widths[i] as number),
      )
      .join("  ")
      .trimEnd(),
  );
}

/** b against a on one case: how many times a's cost, and whether every run of b is on one side of a's. */
export function ratio(
  a: CurvePoint,
  b: CurvePoint,
): { readonly times: number; readonly proven: boolean } {
  return { times: b.usd / a.usd, proven: b.min > a.max || b.max < a.min };
}

/**
 * The pairs the report compares: `x.spec` with `x.direct` (same harness, two ways to prompt), and every
 * other label with `<baseline>.<same arm>` (same prompt, a harness change).
 */
export function curvePairs(
  labels: ReadonlyArray<string>,
  baseline: string,
): ReadonlyArray<{ readonly a: string; readonly b: string }> {
  const arm = (label: string): string => label.slice(label.lastIndexOf(".") + 1);
  const prefix = (label: string): string => label.slice(0, label.lastIndexOf("."));
  const spec = labels
    .filter((label) => arm(label) === "direct" && labels.includes(`${prefix(label)}.spec`))
    .map((label) => ({ a: label, b: `${prefix(label)}.spec` }));
  const harness = labels
    .filter((label) => prefix(label) !== baseline && labels.includes(`${baseline}.${arm(label)}`))
    .map((label) => ({ a: `${baseline}.${arm(label)}`, b: label }));
  return [...spec, ...harness];
}

const CHART_ROWS = 10;

/** The text report: $ table, spec ÷ direct, turns and peak context, then an ASCII chart of $ by case. */
export function renderCurve(
  name: string,
  points: ReadonlyArray<CurvePoint>,
  baseline = "base",
): ReadonlyArray<string> {
  const labels = labelsOf(points);
  const cases = casesOf(points);
  const at = (id: string, label: string): CurvePoint | undefined =>
    points.find((p) => p.id === id && p.label === label);
  const what = (id: string): string => {
    const p = points.find((point) => point.id === id) as CurvePoint;
    return `${String(p.complexity)} · ${p.summary}`;
  };
  const cell = (id: string, label: string, show: (p: CurvePoint) => string): string => {
    const p = at(id, label);
    return p === undefined ? "-" : show(p);
  };
  const lines = [
    `bench suite ${name}: $ per run by task complexity (median, min-max, counted runs)`,
    `claude ${unique(points.map((p) => p.claude)).join(", ")} · models: ${labels
      .map(
        (label) =>
          `${label} ${unique(points.filter((p) => p.label === label).flatMap((p) => p.models)).join(" + ")}`,
      )
      .join(" · ")}`,
    "",
  ];
  lines.push(
    ...grid([
      ["case", "complexity", ...labels],
      ...cases.map((id) => [
        id,
        what(id),
        ...labels.map((label) =>
          cell(
            id,
            label,
            (p) =>
              `${usd2(p.usd)} (${usd2(p.min)}-${usd2(p.max)}) n${String(p.n)}${p.dropped > 0 ? ` -${String(p.dropped)}` : ""}`,
          ),
        ),
      ]),
    ]),
    "",
  );
  for (const { a, b } of curvePairs(labels, baseline)) {
    lines.push(`${b} ÷ ${a} (proven: every run of one on one side of every run of the other)`);
    for (const id of cases) {
      const pa = at(id, a);
      const pb = at(id, b);
      if (pa === undefined || pb === undefined) continue;
      const { times, proven } = ratio(pa, pb);
      const word = times > 1 ? "costs more" : "costs less";
      lines.push(`  ${id}  ${times.toFixed(2)}× · ${word} · ${proven ? "proven" : "runs overlap"}`);
    }
    lines.push("");
  }
  lines.push(
    ...grid([
      ["case", "turns · peak context · wall time", ...labels],
      ...cases.map((id) => [
        id,
        "",
        ...labels.map((label) =>
          cell(
            id,
            label,
            (p) => `${String(Math.round(p.turns))} · ${kTok(p.peak)} · ${p.seconds.toFixed(0)}s`,
          ),
        ),
      ]),
    ]),
    "",
  );
  lines.push(...chart(labels, cases, at));
  lines.push("API-equivalent estimate, not a bill.");
  return lines;
}

function chart(
  labels: ReadonlyArray<string>,
  cases: ReadonlyArray<string>,
  at: (id: string, label: string) => CurvePoint | undefined,
): ReadonlyArray<string> {
  const marks = new Map<string, string>();
  for (const label of labels) {
    const preferred = label.endsWith(".direct") ? "d" : label.endsWith(".spec") ? "s" : "";
    const taken = new Set(marks.values());
    // ponytail: 34 marks; past that the chart needs a legend per case
    const free = `${preferred}123456789abcefghijklmnopqrtuvwxyz`
      .split("")
      .find((char) => !taken.has(char)) as string;
    marks.set(label, free);
  }
  const mark = (label: string): string => marks.get(label) as string;
  const top = Math.max(...labels.flatMap((label) => cases.map((id) => at(id, label)?.usd ?? 0)));
  const rowOf = (usd: number): number => Math.round((usd / top) * (CHART_ROWS - 1));
  const lines: Array<string> = [];
  for (let row = CHART_ROWS - 1; row >= 0; row--) {
    const axis = row === CHART_ROWS - 1 ? usd2(top) : row === 0 ? usd2(0) : "";
    let text = `${axis.padStart(7)} │`;
    for (const id of cases) {
      const here = labels
        .map((label) => ({ label, p: at(id, label) }))
        .filter(({ p }) => p !== undefined && rowOf(p.usd) === row)
        .map(({ label }) => mark(label));
      text += `  ${(here.length > 1 ? "*" : (here[0] ?? " ")).padEnd(4)}`;
    }
    lines.push(text.trimEnd());
  }
  lines.push(`${" ".repeat(7)} └${"─".repeat(cases.length * 6)}`);
  lines.push(`${" ".repeat(9)}${cases.map((id) => `  ${id.padEnd(4)}`).join("")}`);
  lines.push(
    `legend: ${labels.map((label) => `${mark(label)} ${label}`).join(" · ")} · * same spot`,
  );
  return lines;
}

/** A Mermaid xychart (GitHub renders it): one line per label, $ median by case. */
export function mermaidCurve(points: ReadonlyArray<CurvePoint>): ReadonlyArray<string> {
  const labels = labelsOf(points);
  const cases = casesOf(points);
  const top = Math.max(...points.map((p) => p.usd));
  return [
    "```mermaid",
    "xychart-beta",
    '  title "Median $ per run by task complexity"',
    `  x-axis [${cases.map((id) => `"${id}"`).join(", ")}]`,
    `  y-axis "$ per run" 0 --> ${(Math.ceil(top * 10) / 10).toFixed(1)}`,
    ...labels.map(
      (label) =>
        `  line [${cases
          .map((id) => (points.find((p) => p.id === id && p.label === label)?.usd ?? 0).toFixed(2))
          .join(", ")}]`,
    ),
    "```",
    `Lines in order: ${labels.join(", ")}.`,
  ];
}
