import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type * as NodeOs from "node:os";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as SkillInstallModule from "./skill-install.js";

let fakeHome: string;

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeOs>();
  return { ...actual, homedir: () => fakeHome };
});

async function fresh(): Promise<typeof SkillInstallModule> {
  vi.resetModules();
  return import("./skill-install.js");
}

const ASSETS = path.join(import.meta.dirname, "..", "assets", "skills", "spec");

beforeEach(() => {
  fakeHome = mkdtempSync(path.join(tmpdir(), "cc-spend-skill-"));
});

afterEach(() => {
  rmSync(fakeHome, { recursive: true, force: true });
});

const yes = (_question?: string) => Promise.resolve(true);

describe("shippedSkill", () => {
  it("stamps the folder with forward slashes, the bin as a JS literal and one version in every file", async () => {
    const { shippedSkill } = await fresh();
    const templates = {
      "SKILL.md":
        "<!-- cc-spend:managed v__CC_SPEND_VERSION__ -->\nnode __SKILL_DIR__/spec-tool.mjs",
      "spec-tool.mjs": "// cc-spend:managed v__CC_SPEND_VERSION__",
      "context-check.mjs":
        '// cc-spend:managed v__CC_SPEND_VERSION__\nconst B = "__CC_SPEND_BIN__";',
    };
    const { files, version } = shippedSkill(
      templates,
      "C:\\Users\\me\\.claude\\skills\\spec",
      "C:\\p\\cc-spend.js",
    );
    expect(version).toMatch(/^[0-9a-f]{8}$/);
    expect(files.get("SKILL.md")).toContain("node C:/Users/me/.claude/skills/spec/spec-tool.mjs");
    expect(files.get("context-check.mjs")).toContain('const B = "C:\\\\p\\\\cc-spend.js";');
    for (const text of files.values()) expect(text).toContain(`cc-spend:managed v${version}`);
    expect(shippedSkill(templates, "/other", "C:\\p\\cc-spend.js").version).not.toBe(version);
    expect(shippedSkill({}, "/x", "/b").files.get("SKILL.md")).toBe("");
  });
});

describe("installSpecSkill", () => {
  it("fresh install asks once, writes the three files; a second run is a silent no-op", async () => {
    const { installSpecSkill, SPEC_SKILL_DIR, SPEC_SKILL_FILES } = await fresh();
    const confirm = vi.fn(yes);
    const first = await installSpecSkill(confirm);
    expect(confirm).toHaveBeenCalledWith(`Install cc-spend's /spec skill to ${SPEC_SKILL_DIR}?`);
    expect(first).toMatchObject({ installed: true, fromVersion: null, backups: [] });
    for (const name of SPEC_SKILL_FILES) {
      const text = readFileSync(path.join(SPEC_SKILL_DIR, name), "utf8");
      expect(text).toContain(`cc-spend:managed v${String(first.toVersion)}`);
      expect(text).not.toMatch(/__(SKILL_DIR|CC_SPEND_BIN|CC_SPEND_VERSION)__/);
    }
    const again = vi.fn(yes);
    expect(await installSpecSkill(again)).toMatchObject({
      fromVersion: first.toVersion,
      toVersion: first.toVersion,
    });
    expect(again).not.toHaveBeenCalled();
  });

  it("an old managed version is rewritten without a prompt; a missing file comes back", async () => {
    const { installSpecSkill, SPEC_SKILL_DIR } = await fresh();
    const { toVersion } = await installSpecSkill(yes);
    const skill = path.join(SPEC_SKILL_DIR, "SKILL.md");
    writeFileSync(skill, "<!-- cc-spend:managed v00000000 -->\nold");
    rmSync(path.join(SPEC_SKILL_DIR, "spec-tool.mjs"));
    const confirm = vi.fn(yes);
    expect(await installSpecSkill(confirm)).toMatchObject({ fromVersion: "00000000", toVersion });
    expect(confirm).not.toHaveBeenCalled();
    expect(readFileSync(skill, "utf8")).toContain(`v${String(toVersion)}`);
    expect(existsSync(path.join(SPEC_SKILL_DIR, "spec-tool.mjs"))).toBe(true);
  });

  it("a foreign skill: confirm, back up what is replaced, keep the user's other files", async () => {
    const { installSpecSkill, SPEC_SKILL_DIR } = await fresh();
    mkdirSync(SPEC_SKILL_DIR, { recursive: true });
    writeFileSync(path.join(SPEC_SKILL_DIR, "SKILL.md"), "mine");
    writeFileSync(path.join(SPEC_SKILL_DIR, "spec-tool.py"), "print()");
    const confirm = vi.fn(yes);
    const result = await installSpecSkill(confirm);
    expect(confirm.mock.calls[0]?.[0]).toContain("will be replaced");
    expect(result.backups).toHaveLength(1);
    expect(readFileSync(String(result.backups[0]), "utf8")).toBe("mine");
    expect(readFileSync(path.join(SPEC_SKILL_DIR, "spec-tool.py"), "utf8")).toBe("print()");
  });

  it("declined: nothing written", async () => {
    const { installSpecSkill, SPEC_SKILL_DIR } = await fresh();
    expect(await installSpecSkill(() => Promise.resolve(false))).toEqual({
      installed: false,
      fromVersion: null,
      toVersion: null,
      backups: [],
    });
    expect(existsSync(SPEC_SKILL_DIR)).toBe(false);
  });

  it("the installed tools pass their own self-tests", async () => {
    const { installSpecSkill, SPEC_SKILL_DIR } = await fresh();
    await installSpecSkill(yes);
    for (const tool of ["spec-tool.mjs", "context-check.mjs"]) {
      const run = spawnSync(process.execPath, [path.join(SPEC_SKILL_DIR, tool), "--self-test"], {
        encoding: "utf8",
      });
      expect(run.stdout + run.stderr).toContain("self-test done");
      expect(run.status).toBe(0);
    }
  });

  it("the shipped assets are the files the installer reads", () => {
    for (const name of ["SKILL.md", "spec-tool.mjs", "context-check.mjs"]) {
      expect(readFileSync(path.join(ASSETS, name), "utf8")).toContain(
        "cc-spend:managed v__CC_SPEND_VERSION__",
      );
    }
  });
});

describe("formatSkillInstallMessage", () => {
  it("declined, fresh (with and without backups), up to date, updated", async () => {
    const { formatSkillInstallMessage } = await fresh();
    const base = { installed: true, fromVersion: null, toVersion: "bbbb", backups: [] };
    expect(formatSkillInstallMessage({ ...base, installed: false, toVersion: null })).toBe(
      "/spec skill not installed — declined.",
    );
    expect(formatSkillInstallMessage(base)).toBe("Installed the /spec skill (vbbbb).");
    expect(formatSkillInstallMessage({ ...base, backups: ["/a.bak_1"] })).toBe(
      "Installed the /spec skill (vbbbb). Backed up your files: /a.bak_1.",
    );
    expect(formatSkillInstallMessage({ ...base, fromVersion: "bbbb" })).toBe(
      "/spec skill already up to date (vbbbb).",
    );
    expect(formatSkillInstallMessage({ ...base, fromVersion: "aaaa" })).toBe(
      "Updated the /spec skill: vaaaa → vbbbb.",
    );
  });
});

describe("uninstallSpecSkill", () => {
  it("removes the managed files, .state and the empty folder", async () => {
    const { installSpecSkill, uninstallSpecSkill, SPEC_SKILL_DIR } = await fresh();
    await installSpecSkill(yes);
    mkdirSync(path.join(SPEC_SKILL_DIR, ".state"));
    writeFileSync(path.join(SPEC_SKILL_DIR, ".state", "s.json"), "{}");
    expect(uninstallSpecSkill()).toBe(true);
    expect(existsSync(SPEC_SKILL_DIR)).toBe(false);
  });

  it("keeps the user's own files (and the folder), and unmanaged copies of our names", async () => {
    const { installSpecSkill, uninstallSpecSkill, SPEC_SKILL_DIR } = await fresh();
    await installSpecSkill(yes);
    writeFileSync(path.join(SPEC_SKILL_DIR, "spec-tool.py"), "print()");
    writeFileSync(path.join(SPEC_SKILL_DIR, "context-check.mjs"), "// mine");
    expect(uninstallSpecSkill()).toBe(true);
    expect(existsSync(path.join(SPEC_SKILL_DIR, "SKILL.md"))).toBe(false);
    expect(existsSync(path.join(SPEC_SKILL_DIR, "spec-tool.py"))).toBe(true);
    expect(existsSync(path.join(SPEC_SKILL_DIR, "context-check.mjs"))).toBe(true);
  });

  it("specSkillStatus: missing, foreign, managed", async () => {
    const { specSkillStatus, installSpecSkill, SPEC_SKILL_DIR } = await fresh();
    const missing = specSkillStatus();
    expect(missing).toMatchObject({ installed: null, foreign: false });
    expect(missing.shipped).toMatch(/^[0-9a-f]{8}$/);
    mkdirSync(SPEC_SKILL_DIR, { recursive: true });
    writeFileSync(path.join(SPEC_SKILL_DIR, "SKILL.md"), "mine");
    expect(specSkillStatus()).toMatchObject({ installed: null, foreign: true });
    await installSpecSkill(yes);
    expect(specSkillStatus()).toEqual({
      installed: missing.shipped,
      foreign: false,
      shipped: missing.shipped,
    });
  });

  it("a foreign or missing skill is not ours: false, untouched", async () => {
    const { uninstallSpecSkill, SPEC_SKILL_DIR } = await fresh();
    expect(uninstallSpecSkill()).toBe(false);
    mkdirSync(SPEC_SKILL_DIR, { recursive: true });
    writeFileSync(path.join(SPEC_SKILL_DIR, "SKILL.md"), "mine");
    expect(uninstallSpecSkill()).toBe(false);
    expect(readFileSync(path.join(SPEC_SKILL_DIR, "SKILL.md"), "utf8")).toBe("mine");
  });
});
