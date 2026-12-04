import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type * as NodeOs from "node:os";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BenchRunArgs, BenchSuiteArgs } from "./bench.js";
import type * as BenchRunModule from "./bench-run.js";

let fakeHome: string;

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeOs>();
  return { ...actual, homedir: () => fakeHome };
});

async function fresh(): Promise<typeof BenchRunModule> {
  vi.resetModules();
  return import("./bench-run.js");
}

// A stand-in for `claude`: logs what it was given, writes a transcript, prints a result line.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE || "ok";
const cacheWrite = Number(process.env.FAKE_CW || 1000);
if (args[0] === "--version") {
  console.log(mode === "nover" ? "unknown" : "2.1.999 (Claude Code)");
  process.exit(0);
}
const id = args[args.indexOf("--session-id") + 1];
const prompt = fs.readFileSync(0, "utf8");
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({
  args, cwd: process.cwd(), prompt, parent: process.env.CLAUDE_CODE_SESSION_ID ?? null,
  extra: process.env.BENCH_X ?? null, leftover: fs.existsSync("made-by-run.txt"),
  edited: fs.existsSync("CLAUDE.md") ? fs.readFileSync("CLAUDE.md", "utf8") : null,
  untracked: fs.existsSync("notes.txt"), scratch: process.env.CC_SPEND_BENCH_SCRATCH ?? null,
  scratchFiles: process.env.CC_SPEND_BENCH_SCRATCH ? fs.readdirSync(process.env.CC_SPEND_BENCH_SCRATCH) : null,
}) + "\\n");
fs.appendFileSync("made-by-run.txt", "x");
if (process.env.CC_SPEND_BENCH_SCRATCH) fs.writeFileSync(path.join(process.env.CC_SPEND_BENCH_SCRATCH, id), "");
if (mode !== "notranscript") {
  const dir = path.join(process.env.FAKE_PROJECTS, "proj");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, id + ".jsonl"), JSON.stringify({
    type: "assistant", requestId: "r1", sessionId: id, timestamp: new Date().toISOString(),
    message: { id: "m1", model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: cacheWrite },
      content: [{ type: "tool_use", name: "Read" }] },
  }) + "\\n");
}
if (mode === "nojson") { console.log("plain text"); process.exit(0); }
console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, duration_ms: 1500, duration_api_ms: 700,
  num_turns: 1, total_cost_usd: 0.01, permission_denials: mode === "denied" ? [{}] : [], session_id: id }));
`;

let root: string;
let repo: string;
let claude: string;
let logFile: string;

const git = (cwd: string, ...args: Array<string>): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function makeRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  writeFileSync(path.join(dir, "CLAUDE.md"), "base\n");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
}

const calls = (): Array<Record<string, unknown>> =>
  readFileSync(logFile, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

function args(over: Partial<BenchRunArgs> = {}): BenchRunArgs {
  return {
    kind: "run",
    name: "spec",
    label: "base",
    steps: [{ kind: "text", value: "hello" }],
    until: null,
    maxSteps: 10,
    runs: 2,
    warmup: 1,
    model: null,
    budget: 0.5,
    baseline: null,
    given: [],
    check: null,
    claude,
    env: {},
    inPlace: false,
    claudeArgs: [],
    ...over,
  };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "cc-spend-bench-"));
  fakeHome = path.join(root, "home");
  mkdirSync(fakeHome);
  repo = path.join(root, "repo");
  makeRepo(repo);
  claude = path.join(root, "claude");
  writeFileSync(claude, FAKE_CLAUDE, { mode: 0o755 });
  logFile = path.join(root, "calls.jsonl");
  writeFileSync(logFile, "");
  vi.stubEnv("FAKE_LOG", logFile);
  vi.stubEnv("FAKE_PROJECTS", path.join(fakeHome, ".claude", "projects"));
  vi.stubEnv("FAKE_MODE", "ok");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "parent-session");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

describe("runBench", () => {
  it("runs in a reset worktree of the working copy, strips the parent session, saves the label", async () => {
    const { runBench, benchDir, listLabels } = await fresh();
    writeFileSync(path.join(repo, "CLAUDE.md"), "edited\n");
    writeFileSync(path.join(repo, "notes.txt"), "untracked\n");
    const statusBefore = git(repo, "status", "--porcelain");
    const log: Array<string> = [];
    const code = runBench(
      args({ env: { BENCH_X: "1" }, model: "haiku", claudeArgs: ["--x"] }),
      repo,
      (line) => log.push(line),
    );
    expect(code).toBe(0);
    const work = path.join(benchDir("spec"), "work");
    const seen = calls();
    expect(seen).toHaveLength(3);
    for (const call of seen) {
      expect(call).toMatchObject({
        cwd: expect.stringContaining(path.join("bench", "spec", "work")) as unknown,
        prompt: "hello",
        parent: null,
        extra: "1",
        leftover: false, // the run before left a file: reset removed it
        edited: "edited\n",
        untracked: true,
      });
      expect(call.args).toEqual(
        expect.arrayContaining([
          "-p",
          "--output-format",
          "json",
          "--max-budget-usd",
          "0.5",
          "--model",
          "haiku",
          "--x",
        ]),
      );
    }
    expect(git(repo, "status", "--porcelain")).toBe(statusBefore);
    expect(existsSync(work)).toBe(true);
    expect(log[0]).toContain("1 warm-up + 2 run(s)");
    expect(log[0]).toContain("up to $1.5000");
    expect(log[1]).toMatch(/warm-up 1\/1 · \$0\.\d{4} · 1\.5s · ok/);
    expect(log[3]).toMatch(/run 2\/2/);
    expect(log.at(-1)).toContain("2 of 2 run(s) count");
    const [saved] = listLabels("spec");
    expect(saved?.runs.map((run) => run.warmup)).toEqual([true, false, false]);
    expect(saved?.fingerprint).toMatchObject({
      claudeVersion: "2.1.999",
      mode: "worktree",
      args: ["--model", "haiku", "--x"],
    });
    expect(saved?.fingerprint.env).not.toHaveProperty("FAKE_MODE");
    expect(saved?.fingerprint.env).not.toHaveProperty("CLAUDE_CODE_SESSION_ID");
    expect(saved?.fingerprint.tree).toMatch(/^[0-9a-f]{40}$/);
    expect(saved?.runs[1]?.metrics?.tools).toEqual({ Read: 1 });
    // one step: the label file and the log are as before multi-step runs
    expect(saved?.runs[1]).not.toHaveProperty("steps");
    expect(saved?.prompt).toBe("hello");
    expect(log.some((line) => line.includes(" step "))).toBe(false);

    // again: same worktree path is reused, the label is replaced
    const again: Array<string> = [];
    writeFileSync(path.join(root, "prompt.md"), "from file");
    expect(
      runBench(
        args({
          steps: [{ kind: "file", value: path.join(root, "prompt.md") }],
          runs: 1,
          warmup: 0,
        }),
        repo,
        (l) => again.push(l),
      ),
    ).toBe(0);
    expect(calls().at(-1)).toMatchObject({ prompt: "from file", leftover: false });
    expect(again).toContain("replaced the earlier base (3 runs)");
  });

  it("in place outside git: no tree; a failing check, no JSON, no transcript or a denial drops the run", async () => {
    const { runBench, listLabels } = await fresh();
    const plain = path.join(root, "plain");
    mkdirSync(plain);
    const log: Array<string> = [];
    expect(
      runBench(args({ inPlace: true, warmup: 0, runs: 1, check: "exit 3" }), plain, (l) =>
        log.push(l),
      ),
    ).toBe(1);
    expect(log[1]).toContain("dropped: check failed (exit 3)");
    expect(calls()[0]?.cwd).toBe(realpathSync(plain));
    expect(listLabels("spec")[0]?.fingerprint).toMatchObject({ tree: null, mode: "in-place" });

    vi.stubEnv("FAKE_MODE", "nojson");
    expect(runBench(args({ inPlace: true, warmup: 0, runs: 1 }), plain, (l) => log.push(l))).toBe(
      1,
    );
    expect(log.join("\n")).toContain(" · ? · dropped: no result JSON");
    vi.stubEnv("FAKE_MODE", "notranscript");
    runBench(args({ inPlace: true, warmup: 0, runs: 1 }), plain, (l) => log.push(l));
    expect(log.join("\n")).toContain("dropped: no transcript for the session");
    vi.stubEnv("FAKE_MODE", "denied");
    runBench(args({ inPlace: true, warmup: 0, runs: 1, check: "true" }), plain, (l) => log.push(l));
    expect(log.join("\n")).toContain("dropped: 1 permission denial(s)");
    vi.stubEnv("FAKE_MODE", "ok");
    runBench(args({ inPlace: true, warmup: 0, runs: 1, check: "kill -9 $$" }), plain, (l) =>
      log.push(l),
    );
    expect(log.join("\n")).toContain("dropped: check failed (exit 1)");
  });

  it("refuses outside git without --in-place; a missing claude is an error", async () => {
    const { runBench } = await fresh();
    const plain = path.join(root, "plain");
    mkdirSync(plain);
    expect(() => runBench(args(), plain, () => undefined)).toThrow(/Not inside a git repository/);
    expect(() =>
      runBench(
        args({ claude: path.join(root, "no-claude"), inPlace: true }),
        plain,
        () => undefined,
      ),
    ).toThrow(/Cannot run/);
  });

  it("a repository with no commit yet, and a worktree left by another repository", async () => {
    const { runBench, benchDir } = await fresh();
    const empty = path.join(root, "empty");
    mkdirSync(empty);
    git(empty, "init", "-q");
    writeFileSync(path.join(empty, "CLAUDE.md"), "new\n");
    expect(runBench(args({ warmup: 0, runs: 1 }), empty, () => undefined)).toBe(0);
    expect(calls()[0]).toMatchObject({ edited: "new\n" });
    // the bench's worktree belongs to `empty`; running from `repo` makes it again
    expect(runBench(args({ warmup: 0, runs: 1 }), repo, () => undefined)).toBe(0);
    expect(calls()[1]).toMatchObject({ edited: "base\n" });
    expect(git(path.join(benchDir("spec"), "work"), "rev-parse", "--show-toplevel")).toContain(
      "work",
    );
  });

  it("a claude --version without a version number", async () => {
    vi.stubEnv("FAKE_MODE", "nover");
    const { claudeVersion } = await fresh();
    expect(claudeVersion(claude, { ...process.env } as Record<string, string>)).toBeNull();
    expect(claudeVersion(path.join(root, "none"), {})).toBeNull();
  });
});

describe("runBench with steps", () => {
  it("each step a new session in the same folder, no reset between steps; scratch emptied per run", async () => {
    const { runBench, benchDir, listLabels } = await fresh();
    const scratch = path.join(benchDir("spec"), "scratch");
    mkdirSync(scratch, { recursive: true });
    writeFileSync(path.join(scratch, "stale"), "");
    writeFileSync(path.join(root, "two.md"), "two");
    const log: Array<string> = [];
    const steps = [
      { kind: "text", value: "one" },
      { kind: "file", value: path.join(root, "two.md") },
    ] as const;
    expect(runBench(args({ steps, warmup: 0 }), repo, (line) => log.push(line))).toBe(0);
    const seen = calls();
    expect(seen.map((call) => call.prompt)).toEqual(["one", "two", "one", "two"]);
    expect(new Set(seen.map((call) => call.cwd)).size).toBe(1);
    expect(seen.map((call) => call.leftover)).toEqual([false, true, false, true]);
    expect(seen.map((call) => call.scratch)).toEqual(Array(4).fill(scratch));
    expect(seen.map((call) => (call.scratchFiles as Array<string>).length)).toEqual([0, 1, 0, 1]);
    const ids = seen.map((call) => (call.args as Array<string>)[4]);
    expect(new Set(ids).size).toBe(4);
    expect(log[0]).toContain("up to $2.0000 (--budget $0.5000 each step)");
    expect(log[1]).toMatch(/^ {2}run 1\/2 step 1 · \$0\.\d{4} · 1\.5s$/);
    expect(log[2]).toMatch(/^ {2}run 1\/2 step 2 · /);
    expect(log[3]).toMatch(/^ {2}run 1\/2 · \$0\.\d{4} · 3\.0s · ok$/);
    const [saved] = listLabels("spec");
    expect(saved?.prompt).toBe("one\n---\ntwo");
    const [first] = saved?.runs ?? [];
    expect(first?.steps?.map((step) => step.sessionId)).toEqual(ids.slice(0, 2));
    expect(first?.sessionId).toBe(ids[0]);
    expect(first?.result).toMatchObject({ turns: 2, durationMs: 3000, sessionId: ids[0] });
    expect(first?.metrics?.tools).toEqual({ Read: 2 });
  });

  it("--until repeats the last step until it passes, up to --max-steps; a failed step ends the run", async () => {
    const { runBench, listLabels } = await fresh();
    const one = { warmup: 0, runs: 1, steps: [{ kind: "text", value: "go" }] } as const;
    const log: Array<string> = [];
    const until = 'test -d "$CC_SPEND_BENCH_SCRATCH" && test "$(cat made-by-run.txt)" = xxx';
    expect(
      runBench(args({ ...one, until, check: "test -f made-by-run.txt" }), repo, (l) => log.push(l)),
    ).toBe(0);
    expect(calls()).toHaveLength(3);
    const met = listLabels("spec")[0]?.runs[0];
    expect(met).toMatchObject({ ok: true, check: { code: 0 } });
    expect(met?.steps).toHaveLength(3);
    expect(log[3]).toMatch(/^ {2}run 1\/1 step 3 · \$0\.\d{4} · 1\.5s$/);

    expect(
      runBench(args({ ...one, label: "never", until: "false", maxSteps: 2 }), repo, (l) =>
        log.push(l),
      ),
    ).toBe(1);
    expect(calls()).toHaveLength(5);
    expect(log.at(-2)).toContain("dropped: until not met after 2 steps");

    // met at once: one step, so no steps key, but the step line shows
    runBench(args({ ...one, label: "once", until: "true" }), repo, (l) => log.push(l));
    expect(calls()).toHaveLength(6);
    expect(listLabels("spec").find((l) => l.label === "once")?.runs[0]).not.toHaveProperty("steps");
    expect(log.at(-3)).toMatch(/run 1\/1 step 1 · /);

    vi.stubEnv("FAKE_MODE", "nojson");
    const two = [
      { kind: "text", value: "a" },
      { kind: "text", value: "b" },
    ] as const;
    runBench(args({ ...one, label: "broken", steps: two }), repo, (l) => log.push(l));
    expect(calls()).toHaveLength(7);
    expect(log.at(-2)).toMatch(/run 1\/1 · \$0\.\d{4} · \? · dropped: no result JSON on stdout$/);
  });

  it("--next-prompt: a repeated step's prompt is the command's stdout (empty stdout: the last prompt)", async () => {
    const { runBench, listLabels } = await fresh();
    const one = { warmup: 0, runs: 1, steps: [{ kind: "text", value: "plan" }] } as const;
    const until = 'test "$(cat made-by-run.txt)" = xxx';
    const nextPrompt =
      'test "$(cat made-by-run.txt)" = x && echo "Follow /s/main.md: T01 opus"; true';
    expect(runBench(args({ ...one, until, nextPrompt }), repo, () => undefined)).toBe(0);
    expect(calls().map((call) => call.prompt)).toEqual([
      "plan",
      "Follow /s/main.md: T01 opus",
      "plan",
    ]);
    const [saved] = listLabels("spec");
    expect(saved?.recipe?.nextPrompt).toBe(nextPrompt);
  });

  it("a label saved before multi-step runs still loads and compares", async () => {
    const { runBench, compareBench, benchDir, listLabels } = await fresh();
    mkdirSync(benchDir("spec"), { recursive: true });
    const old = {
      schemaVersion: 1,
      name: "spec",
      label: "old",
      createdAt: "2026-11-26T10:00:00.000Z",
      prompt: "hello",
      fingerprint: {
        claudeVersion: "2.1.999",
        mode: "worktree",
        prompt: "2cf24dba5fb0", // sha256("hello"), first 12 hex
        tree: null,
        args: [],
        env: {},
        files: {},
      },
      runs: [
        {
          sessionId: "s-old",
          at: "2026-11-26T10:00:00.000Z",
          warmup: false,
          ok: true,
          problem: null,
          check: null,
          result: {
            subtype: "success",
            isError: false,
            durationMs: 1500,
            apiMs: 700,
            ttftMs: null,
            turns: 1,
            costUsd: 0.01,
            denials: 0,
            terminalReason: null,
            sessionId: "s-old",
          },
          metrics: {
            usd: 0.0141,
            tokens: { input: 10, output: 20, cacheRead: 0, cacheWrite: 1000 },
            byModel: { "claude-haiku-5-5": 0.0141 },
            bySkill: {},
            subagentUsd: 0,
            firstContext: 1010,
            peakContext: 1010,
            tools: { Read: 1 },
            toolResultChars: 0,
            compactions: 0,
            unpricedTurns: 0,
          },
        },
      ],
    };
    writeFileSync(path.join(benchDir("spec"), "old.json"), JSON.stringify(old));
    expect(listLabels("spec").map((l) => l.label)).toEqual(["old"]);
    runBench(args({ label: "new", warmup: 0, runs: 1 }), repo, () => undefined);
    const text = compareBench({ kind: "compare", name: "spec", a: "old", b: "new", json: false });
    expect(text).toContain("bench spec: old (1 run) → new (1 run)");
    expect(text).not.toContain("not comparable");
    expect(text).not.toMatch(/changed: .*prompt/);
  });
});

describe("compareBench", () => {
  it("oldest vs newest, named labels, json, changed repo files, errors", async () => {
    const { runBench, compareBench, benchDir } = await fresh();
    expect(() =>
      compareBench({ kind: "compare", name: "spec", a: null, b: null, json: false }),
    ).toThrow("bench spec needs two labels to compare (has: none)");
    expect(() =>
      compareBench({ kind: "compare", name: "spec", a: "a", b: "b", json: false }),
    ).toThrow("bench spec has no label a (has: none)");
    runBench(args({ warmup: 0, runs: 1 }), repo, () => undefined);
    expect(() =>
      compareBench({ kind: "compare", name: "spec", a: null, b: null, json: false }),
    ).toThrow("(has: base)");
    writeFileSync(path.join(repo, "CLAUDE.md"), "bigger\n");
    runBench(args({ label: "new", warmup: 0, runs: 1 }), repo, () => undefined);
    const text = compareBench({ kind: "compare", name: "spec", a: null, b: null, json: false });
    expect(text).toContain("bench spec: base (1 run) → new (1 run)");
    expect(text).toContain("changed: repo files (CLAUDE.md)");
    const json = JSON.parse(
      compareBench({ kind: "compare", name: "spec", a: "new", b: "base", json: true }),
    ) as {
      a: { label: string };
    };
    expect(json.a.label).toBe("new");
    expect(() =>
      compareBench({ kind: "compare", name: "spec", a: "x", b: "base", json: false }),
    ).toThrow("bench spec has no label x (has: base, new)");
    // git cannot tell which files changed once the worktree is gone
    rmSync(path.join(benchDir("spec"), "work"), { recursive: true, force: true });
    expect(
      compareBench({ kind: "compare", name: "spec", a: null, b: null, json: false }),
    ).toContain("changed: repo files\n");
    // same tree: nothing to diff
    runBench(args({ label: "same", warmup: 0, runs: 1 }), repo, () => undefined);
    expect(
      compareBench({ kind: "compare", name: "spec", a: "new", b: "same", json: false }),
    ).toContain("changed: nothing recorded");
  });

  it("listLabels skips foreign files; a missing bench has none", async () => {
    const { listLabels, benchDir } = await fresh();
    expect(listLabels("nope")).toEqual([]);
    mkdirSync(benchDir("spec"), { recursive: true });
    writeFileSync(path.join(benchDir("spec"), "bad.json"), "{");
    writeFileSync(
      path.join(benchDir("spec"), "old.json"),
      JSON.stringify({ schemaVersion: 0, runs: [] }),
    );
    writeFileSync(path.join(benchDir("spec"), "notes.txt"), "x");
    expect(listLabels("spec")).toEqual([]);
  });
});

describe("runAgainstBaseline", () => {
  const base = (): BenchRunArgs =>
    args({ model: "haiku", runs: 2, warmup: 0, claudeArgs: ["--x"], env: { BENCH_X: "7" } });
  const again = (over: Partial<BenchRunArgs> = {}): BenchRunArgs =>
    args({ label: "try", steps: [], runs: 9, baseline: "base", ...over });

  it("repeats the baseline's recipe, saves the label, compares", async () => {
    const { runBench, runAgainstBaseline, listLabels } = await fresh();
    expect(() => runAgainstBaseline(again(), repo, () => undefined)).toThrow(
      "bench spec has no label base (has: none)",
    );
    runBench(base(), repo, () => undefined);
    expect(listLabels("spec")[0]?.recipe).toMatchObject({ steps: ["hello"], model: "haiku" });
    writeFileSync(logFile, "");
    const same = runAgainstBaseline(again(), repo, () => undefined);
    expect(same.code).toBe(0);
    expect(same.report).toContain("bench spec: base (2 runs) → try (2 runs)");
    expect(same.report).toContain("verdict: no clear change");
    for (const call of calls()) {
      expect(call).toMatchObject({ prompt: "hello", extra: "7" });
      expect(call.args).toEqual(expect.arrayContaining(["--model", "haiku", "--x"]));
    }
  }, 20_000);

  it("exit 1 when the change costs more or no run counts; 0 when it costs less", async () => {
    const { runBench, runAgainstBaseline } = await fresh();
    runBench(base(), repo, () => undefined);
    vi.stubEnv("FAKE_CW", "9000");
    const more = runAgainstBaseline(again(), repo, () => undefined);
    expect(more.code).toBe(1);
    expect(more.report).toContain("verdict: consumes more");

    vi.stubEnv("FAKE_CW", "10");
    expect(runAgainstBaseline(again(), repo, () => undefined).code).toBe(0);

    vi.stubEnv("FAKE_MODE", "denied");
    expect(runAgainstBaseline(again(), repo, () => undefined)).toEqual({
      code: 1,
      report: "bench spec · try: no run counted, nothing to compare",
    });
  }, 20_000);

  it("a label saved before --baseline cannot be repeated", async () => {
    const { runBench, runAgainstBaseline, benchDir } = await fresh();
    runBench(args({ runs: 1, warmup: 0 }), repo, () => undefined);
    const file = path.join(benchDir("spec"), "base.json");
    const { recipe: _recipe, ...old } = JSON.parse(readFileSync(file, "utf8")) as Record<
      string,
      unknown
    >;
    writeFileSync(file, JSON.stringify(old));
    expect(() => runAgainstBaseline(again(), repo, () => undefined)).toThrow(
      "label base was saved before --baseline existed",
    );
  });
});

describe("fingerprint helpers", () => {
  it("hashPath: absent, files, folders, big files by size, depth cap", async () => {
    const { hashPath } = await fresh();
    expect(hashPath(path.join(root, "none"))).toBe("none");
    const dir = path.join(root, "tree");
    mkdirSync(path.join(dir, "a/b/c/d/e/f/g/h/i/j"), { recursive: true });
    writeFileSync(path.join(dir, "small.md"), "x");
    writeFileSync(path.join(dir, "big.bin"), Buffer.alloc(300 * 1024));
    writeFileSync(path.join(dir, "a/b/c/d/e/f/g/h/i/j/deep.md"), "1");
    const before = hashPath(dir);
    writeFileSync(path.join(dir, "a/b/c/d/e/f/g/h/i/j/deep.md"), "2"); // below the depth cap: unseen
    expect(hashPath(dir)).toBe(before);
    writeFileSync(path.join(dir, "big.bin"), Buffer.alloc(300 * 1024, 1)); // same size: unseen
    expect(hashPath(dir)).toBe(before);
    mkdirSync(path.join(dir, ".state"));
    writeFileSync(path.join(dir, ".state", "run.json"), "{}"); // tool state: unseen
    writeFileSync(path.join(dir, "manifest.json"), "{}"); // sync timestamps: unseen
    expect(hashPath(dir)).toBe(before);
    writeFileSync(path.join(dir, "small.md"), "y");
    expect(hashPath(dir)).not.toBe(before);
  });

  it("configFiles: user config, @import targets, MCP servers", async () => {
    const { configFiles } = await fresh();
    expect(configFiles(null)).toMatchObject({
      "~/.claude/CLAUDE.md": "none",
      "~/.claude/*.md": "none",
      "~/.claude.json mcpServers": "none",
    });
    const claudeDir = path.join(fakeHome, ".claude");
    mkdirSync(path.join(claudeDir, "skills", "x"), { recursive: true });
    writeFileSync(path.join(claudeDir, "CLAUDE.md"), "@RTK.md");
    writeFileSync(path.join(claudeDir, "RTK.md"), "rules");
    writeFileSync(path.join(claudeDir, "skills", "x", "SKILL.md"), "skill");
    writeFileSync(
      path.join(fakeHome, ".claude.json"),
      JSON.stringify({ mcpServers: { a: {} }, projects: { "/r": { mcpServers: { b: {} } } } }),
    );
    const files = configFiles("/r");
    expect(files["~/.claude/CLAUDE.md"]).not.toBe("none");
    expect(files["~/.claude/*.md"]).not.toBe("none");
    expect(files["~/.claude/skills"]).not.toBe("none");
    expect(files["~/.claude.json mcpServers"]).not.toBe(
      configFiles("/other")["~/.claude.json mcpServers"],
    );
    expect(configFiles(null)["~/.claude.json mcpServers"]).not.toBe("none");
    writeFileSync(path.join(fakeHome, ".claude.json"), "{}");
    expect(configFiles("/r")["~/.claude.json mcpServers"]).not.toBe("none");
  });

  it("runEnv drops the parent session's vars; envFingerprint keeps Claude vars, secrets as set", async () => {
    const { runEnv, envFingerprint } = await fresh();
    const env = runEnv(
      { CLAUDE_CODE_SESSION_ID: "p", PATH: "/bin", GONE: undefined },
      { ENABLE_TOOL_SEARCH: "true" },
    );
    expect(env).toEqual({ PATH: "/bin", ENABLE_TOOL_SEARCH: "true" });
    expect(
      envFingerprint({
        PATH: "/bin",
        ANTHROPIC_BASE_URL: "http://127.0.0.1:8787",
        ANTHROPIC_API_KEY: "sk-secret",
        CLAUDE_CODE_OAUTH_TOKEN: "t",
        ENABLE_TOOL_SEARCH: "true",
      }),
    ).toEqual({
      ANTHROPIC_API_KEY: "set",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:8787",
      CLAUDE_CODE_OAUTH_TOKEN: "set",
      ENABLE_TOOL_SEARCH: "true",
    });
  });
});

describe("bench suite", () => {
  let assets: string;

  beforeEach(() => {
    assets = path.join(root, "assets");
    mkdirSync(path.join(assets, "fixture", "test"), { recursive: true });
    mkdirSync(path.join(assets, "checks"));
    writeFileSync(path.join(assets, "fixture", "package.json"), '{"type":"module"}\n');
    writeFileSync(
      path.join(assets, "fixture", "test", "ok.test.js"),
      'import { test } from "node:test";\ntest("ok", () => {});\n',
    );
    writeFileSync(path.join(assets, "checks", "pass.mjs"), "process.exit(0);\n");
    writeFileSync(
      path.join(assets, "cases.json"),
      JSON.stringify({
        cases: [
          { id: "c1", complexity: 1, summary: "small", prompt: "do c1", check: "pass.mjs" },
          { id: "c2", complexity: 2, summary: "medium", prompt: "do c2", check: "pass.mjs" },
        ],
      }),
    );
  });

  const suite = (over: Partial<BenchSuiteArgs> = {}): BenchSuiteArgs => ({
    kind: "suite",
    name: "s",
    label: "base",
    baseline: "base",
    cases: [],
    arms: ["direct"],
    runs: 2,
    model: "sonnet",
    planModel: "opus",
    budget: 1,
    maxSteps: 3,
    claude,
    env: {},
    claudeArgs: [],
    ...over,
  });

  it("runs every case interleaved on the fixture, tops up, prints the curve", async () => {
    const { runSuite, listLabels, curveBench, loadCases } = await fresh();
    expect(loadCases(assets).map((c) => c.id)).toEqual(["c1", "c2"]);
    const log: Array<string> = [];
    const out = runSuite(suite(), (line) => log.push(line), assets);
    expect(out.code).toBe(0);
    expect(log[0]).toContain("2 case(s) × direct × 2 run(s), model sonnet, up to $4.0000");
    expect(log.filter((line) => line.startsWith("  c")).map((line) => line.slice(0, 20))).toEqual([
      "  c1 direct run 1/2 ",
      "  c2 direct run 1/2 ",
      "  c1 direct run 2/2 ",
      "  c2 direct run 2/2 ",
    ]);
    expect(calls().map((call) => call.prompt)).toEqual(["do c1", "do c2", "do c1", "do c2"]);
    expect(String(calls()[0]?.cwd)).toContain(path.join("bench", "s.c1", "work"));
    const [saved] = listLabels("s.c1");
    expect(saved?.label).toBe("base.direct");
    expect(saved?.runs.filter((r) => r.ok)).toHaveLength(2);
    expect(saved?.runs[0]?.check?.command).toContain("node --test && node ");
    expect(out.report).toContain("bench suite s: $ per run by task complexity");
    expect(out.report).toContain("legend: d base.direct");

    // same setup (a new Claude Code session's PID is no part of it): topped up to 3, only the missing round runs
    writeFileSync(logFile, "");
    vi.stubEnv("CLAUDE_PID", "4242");
    expect(runSuite(suite({ runs: 3, cases: ["c2"] }), () => undefined, assets).code).toBe(0);
    vi.unstubAllEnvs();
    expect(calls()).toHaveLength(1);
    expect(listLabels("s.c2")[0]?.runs).toHaveLength(3);
    // another model: refused, the saved runs stay
    writeFileSync(logFile, "");
    expect(() =>
      runSuite(suite({ runs: 1, cases: ["c2"], model: "opus" }), () => undefined, assets),
    ).toThrow(
      "bench s.c2 label base.direct was saved with another setup (claude args: --model sonnet → --model opus · bench flags): pick another --label, or delete ",
    );
    expect(readFileSync(logFile, "utf8")).toBe("");
    expect(listLabels("s.c2")[0]?.runs).toHaveLength(3);

    expect(
      JSON.parse(
        curveBench({ kind: "curve", name: "s", format: "json", baseline: "base" }, assets),
      ),
    ).toHaveLength(2);
    expect(
      curveBench({ kind: "curve", name: "s", format: "mermaid", baseline: "base" }, assets),
    ).toContain("xychart-beta");
    expect(() =>
      curveBench({ kind: "curve", name: "none", format: "text", baseline: "base" }, assets),
    ).toThrow("bench suite none has no counted run: cc-spend bench suite none");
  }, 30_000);

  it("the /spec arm: plan, then task steps until the spec tool says done", async () => {
    const { runSuite, listLabels, benchDir } = await fresh();
    expect(() => runSuite(suite({ arms: ["spec"] }), () => undefined, assets)).toThrow(
      "the /spec arm needs the /spec skill",
    );
    const tool = path.join(fakeHome, ".claude", "skills", "spec", "spec-tool.mjs");
    mkdirSync(path.dirname(tool), { recursive: true });
    writeFileSync(tool, 'console.log("Spec done: no open task.");\n');
    const out = runSuite(
      suite({ arms: ["direct", "spec"], cases: ["c1"], runs: 1 }),
      () => undefined,
      assets,
    );
    expect(out.code).toBe(0);
    const scratch = path.join(benchDir("s.c1"), "scratch");
    expect(calls().map((call) => call.prompt)).toEqual([
      "do c1",
      "/spec do c1",
      `Follow the main.md of the only spec folder under ${scratch}: run the next task on this session model (benchmark: no model switch), then stop.`,
    ]);
    const models = calls().map((call) => {
      const argv = call.args as Array<string>;
      return argv[argv.indexOf("--model") + 1];
    });
    expect(models).toEqual(["sonnet", "opus", "sonnet"]);
    const spec = listLabels("s.c1").find((l) => l.label === "base.spec");
    expect(spec?.recipe?.stepModels).toEqual(["opus", null]);
    expect(spec?.recipe?.env).toEqual({ SPEC_HOME: scratch });
    expect(spec?.runs[0]?.steps).toHaveLength(2);
    expect(out.report).toContain("base.spec ÷ base.direct");
  }, 30_000);

  it("unknown case; round 1 with no counted run stops the suite", async () => {
    const { runSuite } = await fresh();
    expect(() => runSuite(suite({ cases: ["c9"] }), () => undefined, assets)).toThrow(
      "bench suite has no case c9 (has: c1, c2)",
    );
    vi.stubEnv("FAKE_MODE", "denied");
    expect(runSuite(suite(), () => undefined, assets)).toEqual({
      code: 1,
      report: "bench suite s: stopped after round 1, no run counted for c1 direct, c2 direct",
    });
    expect(calls()).toHaveLength(2);
  }, 30_000);

  it("suiteAssets points into the package", async () => {
    const { suiteAssets } = await fresh();
    expect(existsSync(path.join(suiteAssets(), "cases.json"))).toBe(true);
  });
});
