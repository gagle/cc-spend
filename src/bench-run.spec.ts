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

import type { BenchRunArgs } from "./bench.js";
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
  untracked: fs.existsSync("notes.txt"),
}) + "\\n");
fs.writeFileSync("made-by-run.txt", "x");
if (mode !== "notranscript") {
  const dir = path.join(process.env.FAKE_PROJECTS, "proj");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, id + ".jsonl"), JSON.stringify({
    type: "assistant", requestId: "r1", sessionId: id, timestamp: new Date().toISOString(),
    message: { id: "m1", model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 1000 },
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
    prompt: "hello",
    promptFile: null,
    runs: 2,
    warmup: 1,
    model: null,
    budget: 0.5,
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

    // again: same worktree path is reused, the label is replaced
    const again: Array<string> = [];
    writeFileSync(path.join(root, "prompt.md"), "from file");
    expect(
      runBench(
        args({ promptFile: path.join(root, "prompt.md"), prompt: null, runs: 1, warmup: 0 }),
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
