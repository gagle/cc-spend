import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const BIN_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "bin",
  "cc-spend.js",
);

describe("cc-spend CLI (built)", () => {
  it("prints the usage block for --help", async () => {
    const { stdout } = await execFileAsync("node", [BIN_PATH, "--help"]);
    expect(stdout).toContain("cc-spend <operation>");
    expect(stdout).toContain("calendar");
    expect(stdout).toContain("init");
    expect(stdout).toContain("statusline");
  });

  it("exits non-zero with a clear message for an unknown operation", async () => {
    await expect(execFileAsync("node", [BIN_PATH, "bogus-op"])).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Unknown argument: bogus-op"),
    });
  });

  it("exits non-zero with a clear message for an unknown flag", async () => {
    await expect(execFileAsync("node", [BIN_PATH, "init", "--nope"])).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Unknown argument: --nope"),
    });
  });

  describe("first run in an empty HOME", () => {
    // The detached usage refresher may still be writing into HOME when a test ends: cleanup retries.
    function sandbox(organizationType: string): string {
      const home = mkdtempSync(path.join(tmpdir(), "cc-spend-e2e-"));
      writeFileSync(
        path.join(home, ".claude.json"),
        JSON.stringify({ oauthAccount: { emailAddress: "e2e@example.com", organizationType } }),
      );
      return home;
    }

    function run(home: string, args: Array<string>, input = ""): { stdout: string; ms: number } {
      const started = performance.now();
      const result = spawnSync("node", [BIN_PATH, ...args], {
        input,
        encoding: "utf8",
        // No network from the e2e run: the refresher has no token to use.
        env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CODE_OAUTH_TOKEN: "" },
      });
      expect(result.status).toBe(0);
      return { stdout: result.stdout, ms: performance.now() - started };
    }

    it("statusline renders on the first call, writes no 1970 history, stays fast", () => {
      const home = sandbox("claude_enterprise");
      const payload = JSON.stringify({
        session_id: "e2e",
        model: { display_name: "Opus" },
        cost: { total_cost_usd: 1 },
      });
      run(home, ["--statusline-line"], payload); // warm the OS file cache
      const { stdout, ms } = run(home, ["--statusline-line"], payload);
      expect(stdout).toContain("🤖 Opus");
      expect(stdout).toContain("run: cc-spend init");
      // Generous bound for shared CI runners; locally it is well under 150ms.
      expect(ms).toBeLessThan(1500);
      const usage = JSON.parse(
        readFileSync(
          path.join(home, ".config", "cc-spend", "accounts", "e2e_example_com", "usage.json"),
          "utf8",
        ),
      ) as { days: Record<string, number> };
      expect(Object.keys(usage.days)).toHaveLength(0);
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });

    it("Pro: an old cache with limit resets and a layout naming `resets` render without them", () => {
      const home = sandbox("claude_pro");
      const root = path.join(home, ".config", "cc-spend");
      const dir = path.join(root, "accounts", "e2e_example_com");
      mkdirSync(dir, { recursive: true });
      const now = Date.now();
      const day = 24 * 3600 * 1000;
      // Fresh fetchedAt: the render uses it and starts no refresher.
      writeFileSync(
        path.join(dir, "api-cache.json"),
        JSON.stringify({
          schemaVersion: 1,
          fetchedAt: now,
          extraUsage: null,
          fiveHour: { pct: 40, resetsAt: null },
          sevenDay: { pct: 5, resetsAt: null },
          resets: [
            { left: 1, endsAt: now + 40 * day },
            { left: 1, endsAt: now + 10 * day },
            { left: 3, endsAt: now - day },
          ],
        }),
      );
      // A layout saved while the resets part existed (v2).
      writeFileSync(
        path.join(root, "statusline.json"),
        JSON.stringify({ schemaVersion: 2, rows: [["model", "limits", "resets"]] }),
      );
      const payload = JSON.stringify({
        session_id: "e2e",
        model: { display_name: "Opus" },
        rate_limits: { five_hour: { used_percentage: 40 }, seven_day: { used_percentage: 5 } },
      });
      const line = run(home, ["--statusline-line"], payload).stdout.replace(
        new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"),
        "",
      );
      expect(line.trimEnd()).toBe("🤖 Opus | ⏱ 40%/5h 5%/7d");
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });

    it("garbage on stdin still prints a line", () => {
      const home = sandbox("claude_pro");
      expect(run(home, ["--statusline-line"], "{not json").stdout).toContain("⏱");
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });

    it("the /spec skill installs from the built package and its tools run on this OS", () => {
      const home = sandbox("claude_pro");
      const env = { ...process.env, HOME: home, USERPROFILE: home, SPEC_HOME: "" };
      const entry = pathToFileURL(
        path.join(path.dirname(BIN_PATH), "..", "dist", "skill-install.js"),
      );
      const install = spawnSync(
        "node",
        [
          "-e",
          `import(${JSON.stringify(entry.href)}).then((m) => m.installSpecSkill(() => Promise.resolve(true)))`,
        ],
        { encoding: "utf8", env },
      );
      expect(install.stderr).toBe("");
      const dir = path.join(home, ".claude", "skills", "spec");
      expect(readFileSync(path.join(dir, "SKILL.md"), "utf8")).toContain(
        `node ${dir.replaceAll("\\", "/")}/spec-tool.mjs`,
      );
      for (const tool of ["spec-tool.mjs", "context-check.mjs"]) {
        const run = spawnSync("node", [path.join(dir, tool), "--self-test"], {
          encoding: "utf8",
          env,
        });
        expect(run.stdout + run.stderr).toContain("self-test done");
        expect(run.status).toBe(0);
      }
      const created = spawnSync("node", [path.join(dir, "spec-tool.mjs"), "new", "e2e goal"], {
        encoding: "utf8",
        env,
      });
      expect(created.stdout.trim().startsWith(path.join(home, ".claude", "specs"))).toBe(true);
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });

    it("calendar on Pro prints the notice; on enterprise without a TTY prints one frame", () => {
      const pro = sandbox("claude_pro");
      expect(run(pro, ["calendar"]).stdout).toContain("Claude Pro");
      const enterprise = sandbox("claude_enterprise");
      const frame = run(enterprise, ["calendar"]).stdout;
      expect(frame).toContain("This month:");
      expect(frame).toContain("q quit");
      rmSync(pro, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      rmSync(enterprise, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
  });
});
