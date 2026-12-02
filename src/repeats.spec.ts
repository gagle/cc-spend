import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { cacheWriteRate, ratesFor, tokensCost } from "./pricing.js";
import {
  findRepeats,
  formatRepeats,
  parseRepeatsArgs,
  parseToolCalls,
  parseToolResults,
  type RepeatFilter,
  type RepeatsArgs,
  repeatsOutput,
  resolveRepeats,
  templateOf,
} from "./repeats.js";

const NONE: RepeatFilter = { since: null, range: null, project: null };
const ARGS: RepeatsArgs = {
  period: null,
  sessions: [],
  since: null,
  project: null,
  min: 2,
  json: false,
};

interface Call {
  readonly id?: string;
  readonly name: unknown;
  readonly input?: unknown;
}

function line(
  id: string,
  calls: ReadonlyArray<Call>,
  extra: Record<string, unknown> = {},
  model = "claude-opus-5-5",
): string {
  return JSON.stringify({
    type: "assistant",
    requestId: `r-${id}`,
    sessionId: "s1",
    timestamp: "2026-11-28T10:00:00.000Z",
    cwd: "/work/app",
    message: {
      id: `m-${id}`,
      model,
      usage: { input_tokens: 0, output_tokens: 1_000_000 },
      content: calls.map((call) => ({ type: "tool_use", ...call })),
    },
    ...extra,
  });
}
const bash = (command: string): Call => ({ name: "Bash", input: { command } });

describe("templateOf", () => {
  it("turns the literals of a Bash command into slots, first alternative wins", () => {
    expect(
      templateOf(
        "Bash",
        "git -C /a/b show 1ca1599  -n 3 'x /y 4' src/x.ts 6f1c0a2e-1111-2222-3333-444455556666",
      ),
    ).toEqual({
      template: "git -C <path> show <sha> -n <n> <str> <path> <id>",
      params: [
        { kind: "path", value: "/a/b" },
        { kind: "sha", value: "1ca1599" },
        { kind: "n", value: "3" },
        { kind: "str", value: "'x /y 4'" },
        { kind: "path", value: "src/x.ts" },
        { kind: "id", value: "6f1c0a2e-1111-2222-3333-444455556666" },
      ],
    });
    expect(templateOf("Bash", 'echo "a \\" b" ~/x ../y/').template).toBe(
      "echo <str> <path> <path>",
    );
    expect(templateOf("Bash", "deadbeef 1000000").template).toBe("deadbeef <n>"); // no digit, no letter
  });

  it("keeps every other tool's input exact", () => {
    expect(templateOf("Read", '{"file_path":"/a/1"}')).toEqual({
      template: '{"file_path":"/a/1"}',
      params: [],
    });
  });
});

describe("parseToolCalls", () => {
  it("reads the tool_use blocks of an assistant line, Bash as its command, others as stable JSON", () => {
    const calls = parseToolCalls(
      line("1", [bash("ls"), { name: "Read", input: { limit: 2, file_path: "/f" } }, { name: 5 }]),
    );
    expect(calls).toEqual([
      {
        id: "",
        tool: "Bash",
        input: "ls",
        sessionId: "s1",
        timestamp: "2026-11-28T10:00:00.000Z",
        cwd: "/work/app",
        turnKey: "r-1|m-1",
      },
      expect.objectContaining({ tool: "Read", input: '{"file_path":"/f","limit":2}' }),
    ]);
  });

  it("falls back on the uuid and fills what is missing", () => {
    const raw = JSON.stringify({
      type: "assistant",
      uuid: "u1",
      message: { content: [null, { type: "text" }, { type: "tool_use", name: "Glob" }] },
    });
    expect(parseToolCalls(raw)).toEqual([
      {
        id: "",
        tool: "Glob",
        input: "{}",
        sessionId: "unknown",
        timestamp: "",
        cwd: "",
        turnKey: "|u1",
      },
    ]);
    expect(
      parseToolCalls(
        JSON.stringify({ type: "assistant", message: { content: [bashNoCommand()] } }),
      )[0]?.input,
    ).toBe('{"command":5}');
  });

  it("ignores garbage, user lines and lines without content", () => {
    expect(parseToolCalls("{not json")).toEqual([]);
    expect(parseToolCalls("null")).toEqual([]);
    expect(parseToolCalls(JSON.stringify({ type: "user", message: { content: [] } }))).toEqual([]);
    expect(parseToolCalls(JSON.stringify({ type: "assistant", message: {} }))).toEqual([]);
  });
});

function bashNoCommand(): Record<string, unknown> {
  return { type: "tool_use", name: "Bash", input: { command: 5 } };
}

describe("findRepeats", () => {
  it("groups by template, shares a response's $ among its calls, keeps the varying slots", () => {
    const lines = [
      line("1", [bash("pnpm vitest run src/a.spec.ts"), bash("git status")]),
      line("1", [bash("pnpm vitest run src/a.spec.ts"), bash("git status")]), // same response again
      line("2", [bash("pnpm vitest run src/b.spec.ts")], { sessionId: "s2" }),
      line("3", [bash("git status")]),
      line("4", [bash("only once")]),
      line("5", [bash("cat -n 5 x/y")], {}, "no-such-model"),
      line("6", [bash("cat -n 5 x/y")], {}, "no-such-model"),
      JSON.stringify({
        type: "assistant",
        message: { content: [{ type: "tool_use", name: "T" }] },
      }),
      "",
    ];
    const report = findRepeats([lines], NONE, 2);
    expect(report.calls).toBe(10); // the unpriced line without usage counts, $0
    expect(report.groups.map((g) => [g.template, g.count, g.variants, g.sessions])).toEqual([
      ["git status", 3, 1, 1],
      ["pnpm vitest run <path>", 3, 2, 2],
      ["cat -n <n> <path>", 2, 1, 1],
    ]);
    const [git, vitest, cat] = report.groups;
    expect(vitest?.slots).toEqual([{ kind: "path", values: ["src/a.spec.ts", "src/b.spec.ts"] }]);
    expect(cat?.slots).toEqual([]); // constants are not inputs
    expect(cat?.usd).toBe(0); // no price
    // 4 priced responses of $X: response 1 counted once and split between its 2 calls → 1.5X each
    expect(git?.usd).toBeCloseTo(vitest?.usd ?? 0, 9);
    expect(report.usd).toBeCloseTo(((git?.usd ?? 0) / 1.5) * 4, 9);
    expect(report.usd).toBeGreaterThan(0);
  });

  it("filters by time, local day and project", () => {
    const at = (id: string, timestamp: string, cwd = "/work/app"): string =>
      line(id, [bash("ls")], { timestamp, cwd });
    const lines = [
      at("1", "2026-11-28T08:00:00.000Z"),
      at("2", "2026-11-28T11:00:00.000Z"),
      at("3", "2026-11-28T12:00:00.000Z", "/work/app/sub"),
      at("4", "2026-11-28T12:00:00.000Z", "/work/other"),
      at("5", "2026-11-28T12:00:00.000Z", ""),
      at("6", ""),
    ];
    const since = findRepeats([lines], { ...NONE, since: "2026-11-28T10:00:00.000Z" }, 2);
    expect(since.calls).toBe(4);
    const day = findRepeats(
      [lines],
      { ...NONE, range: { label: "x", from: "2026-11-01", to: "2026-11-30" } },
      2,
    );
    expect(day.calls).toBe(5);
    expect(findRepeats([lines], { ...NONE, project: "/work/app" }, 2).calls).toBe(4);
  });

  it("caps sample values and clips long ones", () => {
    const lines = Array.from({ length: 7 }, (_, i) =>
      line(String(i), [bash(`echo '${"x".repeat(70)}${String(i)}'`)]),
    );
    const [group] = findRepeats([lines], NONE, 2).groups;
    expect(group?.slots[0]?.values).toHaveLength(5);
    expect(group?.slots[0]?.values[0]).toHaveLength(60);
    expect(group?.slots[0]?.values[0]?.endsWith("…")).toBe(true);
  });
});

describe("parseToolResults", () => {
  it("reads each tool_result's id and content length", () => {
    const raw = JSON.stringify({
      type: "user",
      message: {
        content: [
          null,
          { type: "text", text: "tool_result" },
          { type: "tool_result", tool_use_id: 5, content: "x" },
          { type: "tool_result", tool_use_id: "a", content: "abc" },
          { type: "tool_result", tool_use_id: "b", content: [{ type: "text", text: "y" }] },
          { type: "tool_result", tool_use_id: "c" },
        ],
      },
    });
    expect(parseToolResults(raw)).toEqual([
      ["a", 3],
      ["b", JSON.stringify([{ type: "text", text: "y" }]).length],
      ["c", 2],
    ]);
  });

  it("ignores lines without a tool_result, garbage and lines without content", () => {
    expect(parseToolResults(JSON.stringify({ type: "user" }))).toEqual([]);
    expect(parseToolResults('{"tool_result"')).toEqual([]);
    expect(parseToolResults(JSON.stringify("tool_result"))).toEqual([]); // not an object
    expect(parseToolResults(JSON.stringify({ x: "tool_result" }))).toEqual([]);
    expect(parseToolResults(JSON.stringify({ message: { content: "tool_result" } }))).toEqual([]);
  });
});

function usage(raw: string, input: number, output: number): string {
  const entry = JSON.parse(raw) as { message: { usage: unknown } };
  entry.message.usage = { input_tokens: input, output_tokens: output };
  return JSON.stringify(entry);
}
const results = (chars: Record<string, number>): string =>
  JSON.stringify({
    type: "user",
    message: {
      content: Object.entries(chars).map(([id, n]) => ({
        type: "tool_result",
        tool_use_id: id,
        content: "r".repeat(n),
      })),
    },
  });

describe("findRepeats result cost", () => {
  it("prices the context growth the next response pays for, split by result length", () => {
    const ls = (id: string): Call => ({ id, name: "Bash", input: { command: "ls" } });
    const pwd = (id: string): Call => ({ id, name: "Bash", input: { command: "pwd" } });
    const lines = [
      usage(line("1", [ls("t1"), pwd("t2")]), 1000, 10),
      results({ t1: 300, t2: 100 }),
      usage(line("2", [ls("t3"), pwd("t4")]), 5010, 10), // grew 4000 past turn 1 + its output
      usage(line("3", [ls("t5")]), 7020, 10), // grew 2000; turn 2's calls have no result → equal split
      usage(line("4", [], {}, "no-such-model"), 9000, 10), // unpriced next → turn 3 result $0
    ];
    const rate = cacheWriteRate(
      ratesFor("claude-opus-5-5") as NonNullable<ReturnType<typeof ratesFor>>,
      "5m",
    );
    const grew1 = tokensCost(4000, rate);
    const grew2 = tokensCost(2000, rate);
    const report = findRepeats([lines], NONE, 2);
    const by = Object.fromEntries(report.groups.map((g) => [g.template, g]));
    expect(by.ls?.resultUsd).toBeCloseTo(grew1 * 0.75 + grew2 / 2, 12);
    expect(by.pwd?.resultUsd).toBeCloseTo(grew1 * 0.25 + grew2 / 2, 12);
    expect((by.ls?.usd ?? 0) - (by.ls?.resultUsd ?? 0)).toBeGreaterThan(0); // share kept
  });

  it("charges no result cost to the last response or when the context did not grow", () => {
    const lines = [line("1", [bash("ls")]), line("2", [bash("ls")])]; // output 1M, context 0
    const [group] = findRepeats([lines], NONE, 2).groups;
    expect(group?.resultUsd).toBe(0);
  });
});

describe("findRepeats sequences", () => {
  const file = (name: string, commands: string): ReadonlyArray<string> =>
    commands.split(" ").map((command, i) => line(`${name}${String(i)}`, [bash(command)]));
  it("keeps maximal, non-overlapping sequences of 2-4 calls seen min times in one file", () => {
    const report = findRepeats(
      [
        file("f1", "a b x a b y a b"),
        file("f2", "a b c z a b c"), // b → c only inside a → b → c: dropped
        file("f3", "p q p q p"), // p → q → p overlaps itself: once
        file("f4", "k"),
        file("f5", "l"), // k → l across files: never
        file("f6", "k"),
        file("f7", "l"),
        file("f8", "s s s s"), // one call repeated: a group
      ],
      NONE,
      2,
    );
    expect(
      report.sequences.map((q) => [q.steps.map((s) => s.template).join(">"), q.count]),
    ).toEqual([
      ["a>b", 5],
      ["a>b>c", 2],
      ["p>q", 2],
      ["q>p", 2],
    ]);
    const turnUsd = report.usd / report.calls; // one call per response, all priced alike
    expect(report.sequences[0]?.usd).toBeCloseTo(10 * turnUsd, 9);
    expect(report.sequences[0]?.steps[0]).toEqual({ tool: "Bash", template: "a" });
    expect(findRepeats([file("f1", "a b x a b")], NONE, 3).sequences).toEqual([]); // below min
  });
});

describe("parseRepeatsArgs", () => {
  it("parses every flag", () => {
    expect(
      parseRepeatsArgs([
        "month",
        "--session",
        "ab",
        "--session",
        "cd",
        "--since",
        "2026-11-28T10:00:00+01:00",
        "--project",
        "/p",
        "--min",
        "3",
        "--json",
      ]),
    ).toEqual({
      period: "month",
      sessions: ["ab", "cd"],
      since: "2026-11-28T09:00:00.000Z",
      project: path.resolve("/p"),
      min: 3,
      json: true,
    });
    expect(parseRepeatsArgs([])).toEqual(ARGS);
  });

  it("names the bad flag", () => {
    expect(parseRepeatsArgs(["--session"])).toMatch(/--session needs/);
    expect(parseRepeatsArgs(["--since", "soon"])).toMatch(/--since needs/);
    expect(parseRepeatsArgs(["--since"])).toMatch(/--since needs/);
    expect(parseRepeatsArgs(["--project"])).toMatch(/--project needs/);
    expect(parseRepeatsArgs(["--min", "1"])).toMatch(/--min needs/);
    expect(parseRepeatsArgs(["--min", "x"])).toMatch(/--min needs/);
    expect(parseRepeatsArgs(["week", "month"])).toBe("Unknown repeats argument: month");
    expect(parseRepeatsArgs(["--nope"])).toBe("Unknown repeats argument: --nope");
  });
});

describe("resolveRepeats and runRepeats", () => {
  let root: string;
  const now = new Date("2026-11-28T12:00:00.000Z");

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "repeats-"));
    mkdirSync(path.join(root, "proj"));
    writeFileSync(
      path.join(root, "proj", "aaaa1111.jsonl"),
      [line("1", [bash("ls")]), line("2", [bash("ls")])].join("\n"),
    );
    const old = path.join(root, "proj", "bbbb2222.jsonl");
    writeFileSync(old, line("3", [bash("ls")]));
    utimesSync(old, new Date("2026-01-01"), new Date("2026-01-01"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("scans a period's recent transcripts, or only the named sessions", () => {
    const week = resolveRepeats(ARGS, now, root);
    expect(typeof week !== "string" && week.files.map((f) => path.basename(f))).toEqual([
      "aaaa1111.jsonl",
    ]);
    expect(typeof week !== "string" && week.filter.range?.label).toBe("last 7 days");
    const sessions = resolveRepeats({ ...ARGS, sessions: ["bbbb"] }, now, root);
    expect(typeof sessions !== "string" && sessions.filter.range).toBeNull();
    expect(typeof sessions !== "string" && sessions.files).toHaveLength(1);
    expect(resolveRepeats({ ...ARGS, sessions: ["zz"] }, now, root)).toBe(
      "No transcript for session zz",
    );
    expect(resolveRepeats({ ...ARGS, period: "nope" }, now, root)).toBe("Unknown period: nope");
  });

  it("prints text or JSON, and throws on a bad scope", () => {
    expect(repeatsOutput(ARGS, now, root)).toContain("Bash  ls");
    const json = JSON.parse(
      repeatsOutput({ ...ARGS, json: true, sessions: ["aaaa"] }, now, root),
    ) as Record<string, unknown>;
    expect(json).toMatchObject({
      sessions: ["aaaa"],
      range: null,
      calls: 2,
      min: 2,
      sequences: [], // one call repeated is a group, not a sequence
    });
    expect(() => repeatsOutput({ ...ARGS, sessions: ["zz"] }, now, root)).toThrow(/No transcript/);
  });
});

describe("formatRepeats", () => {
  it("says when nothing repeats", () => {
    expect(formatRepeats({ calls: 3, usd: 0, groups: [], sequences: [] }, NONE)).toContain(
      "Nothing repeats: no script to write.",
    );
  });

  it("shows the scope, the slots and a tail past the shown groups", () => {
    const group = {
      tool: "Bash",
      template: "x <n>",
      count: 2,
      variants: 2,
      sessions: 1,
      usd: 0.5,
      resultUsd: 0.1,
      slots: [{ kind: "n" as const, values: ["1", "2"] }],
      example: "x 1",
    };
    const text = formatRepeats(
      {
        calls: 40,
        usd: 9,
        groups: Array.from({ length: 16 }, () => group),
        sequences: Array.from({ length: 11 }, () => ({
          steps: [
            { tool: "Bash", template: "x <n>" },
            { tool: "Read", template: "{}" },
          ],
          count: 2,
          usd: 1,
        })),
      },
      {
        since: "2026-11-28T10:00:00.000Z",
        range: { label: "today", from: "a", to: "b" },
        project: "/p",
      },
    );
    expect(text).toContain("Repeated operations · today · since 2026-11-28T10:00:00.000Z · /p");
    expect(text).toContain("<n>: 1, 2");
    expect(text.match(/… 1 more \(--json for all\)/g)).toHaveLength(2); // groups and sequences
    expect(text).toContain("Repeated sequences");
    expect(text).toContain("     2    $1.00  Bash x <n> → Read {}");
    const short = formatRepeats(
      {
        calls: 4,
        usd: 1,
        groups: [group],
        sequences: [{ steps: [{ tool: "Bash", template: "x <n>" }], count: 2, usd: 1 }],
      },
      NONE,
    );
    expect(short).toContain("Repeated sequences");
    expect(short).not.toContain("more (--json for all)");
  });
});
