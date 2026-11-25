import { readFileSync, rmdirSync, rmSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "./config.js";
import { binPath } from "./statusline-install.js";
import {
  assetsDir,
  backupFile,
  CLAUDE_DIR,
  computeShippedVersion,
  type ConfirmFn,
  defaultConfirm,
  readIfExists,
  stampVersion,
} from "./statusline-shared.js";

/** Where Claude Code finds the `/spec` skill. */
export const SPEC_SKILL_DIR = path.join(CLAUDE_DIR, "skills", "spec");

/** The files cc-spend owns in the skill folder. Anything else there (a user's own scripts, `.state/`) is left
 * alone by install; uninstall drops only these and `.state/`. */
export const SPEC_SKILL_FILES = ["SKILL.md", "spec-tool.mjs", "context-check.mjs"] as const;

// `<!-- … -->` in SKILL.md, `// …` in the scripts: match the marker text alone.
const SKILL_MARKER_REGEX = /cc-spend:managed v([0-9a-f]{8})/;
const SKILL_DIR_PLACEHOLDER = "__SKILL_DIR__";
const BIN_PLACEHOLDER = "__CC_SPEND_BIN__";

export interface SkillInstallResult {
  readonly installed: boolean;
  readonly fromVersion: string | null; // null = no prior managed install
  readonly toVersion: string | null; // null = declined
  readonly backups: ReadonlyArray<string>; // copies of foreign files that were replaced
}

function skillVersion(content: string | null): string | null {
  return content === null ? null : (SKILL_MARKER_REGEX.exec(content)?.[1] ?? null);
}

/** The templates stamped with the skill folder (forward slashes: the commands run in bash and PowerShell
 * alike) and the bin `context-check.mjs` runs, then with one content hash over all three files, so any change
 * in any file, or a moved package, rewrites them. */
export function shippedSkill(
  templates: Readonly<Record<string, string>>,
  skillDir: string,
  bin: string,
): { readonly files: ReadonlyMap<string, string>; readonly version: string } {
  const dir = skillDir.replaceAll("\\", "/");
  const binLiteral = JSON.stringify(bin).slice(1, -1); // lands inside a JS string literal
  const stamped = SPEC_SKILL_FILES.map(
    (name) =>
      [
        name,
        (templates[name] ?? "")
          .replaceAll(SKILL_DIR_PLACEHOLDER, dir)
          .replaceAll(BIN_PLACEHOLDER, binLiteral),
      ] as const,
  );
  const version = computeShippedVersion(stamped.map(([, text]) => text).join("\0"));
  return {
    files: new Map(stamped.map(([name, text]) => [name, stampVersion(text, version)])),
    version,
  };
}

function readTemplates(): Record<string, string> {
  const dir = path.join(assetsDir(), "skills", "spec");
  return Object.fromEntries(
    SPEC_SKILL_FILES.map((name) => [name, readFileSync(path.join(dir, name), "utf8")]),
  );
}

/**
 * Installs or updates `~/.claude/skills/spec`. Managed already (marker in SKILL.md) → rewrite only the files
 * whose version differs, no prompt. Otherwise → confirm, back up each foreign file it replaces, write all three.
 */
export async function installSpecSkill(
  confirm: ConfirmFn = defaultConfirm,
  skillDir: string = SPEC_SKILL_DIR,
): Promise<SkillInstallResult> {
  const shipped = shippedSkill(readTemplates(), skillDir, binPath());
  const file = (name: string) => path.join(skillDir, name);
  const fromVersion = skillVersion(readIfExists(file("SKILL.md")));

  let backups: ReadonlyArray<string> = [];
  if (fromVersion === null) {
    const foreign = readIfExists(file("SKILL.md")) !== null;
    const proceed = await confirm(
      foreign
        ? `The /spec skill in ${skillDir} will be replaced with cc-spend's (your files are backed up).`
        : `Install cc-spend's /spec skill to ${skillDir}?`,
    );
    if (!proceed) return { installed: false, fromVersion: null, toVersion: null, backups: [] };
    backups = SPEC_SKILL_FILES.flatMap((name) => backupFile(file(name)) ?? []);
  }

  for (const [name, content] of shipped.files) {
    if (skillVersion(readIfExists(file(name))) !== shipped.version) {
      writeFileAtomic(file(name), content);
    }
  }
  return { installed: true, fromVersion, toVersion: shipped.version, backups };
}

/** For `doctor`: the installed skill's version (null = none or not ours, `foreign` tells which) and the
 * version this package would install. */
export function specSkillStatus(skillDir: string = SPEC_SKILL_DIR): {
  readonly installed: string | null;
  readonly foreign: boolean;
  readonly shipped: string;
} {
  const content = readIfExists(path.join(skillDir, "SKILL.md"));
  return {
    installed: skillVersion(content),
    foreign: content !== null && skillVersion(content) === null,
    shipped: shippedSkill(readTemplates(), skillDir, binPath()).version,
  };
}

export function formatSkillInstallMessage(result: SkillInstallResult): string {
  if (!result.installed) return "/spec skill not installed — declined.";
  if (result.fromVersion === null) {
    const backupNote =
      result.backups.length > 0 ? ` Backed up your files: ${result.backups.join(", ")}.` : "";
    return `Installed the /spec skill (v${String(result.toVersion)}).${backupNote}`;
  }
  if (result.fromVersion === result.toVersion) {
    return `/spec skill already up to date (v${result.fromVersion}).`;
  }
  return `Updated the /spec skill: v${result.fromVersion} → v${String(result.toVersion)}.`;
}

/** Removes the managed skill files and `.state/`; the folder too when nothing else is left in it. A skill
 * without the marker is not ours: untouched. Specs (in ~/.claude/specs) are user data: kept. */
export function uninstallSpecSkill(skillDir: string = SPEC_SKILL_DIR): boolean {
  if (skillVersion(readIfExists(path.join(skillDir, "SKILL.md"))) === null) return false;
  for (const name of SPEC_SKILL_FILES) {
    const file = path.join(skillDir, name);
    if (skillVersion(readIfExists(file)) !== null) rmSync(file, { force: true });
  }
  rmSync(path.join(skillDir, ".state"), { recursive: true, force: true });
  try {
    rmdirSync(skillDir);
  } catch {
    // Not empty: the user keeps their own files there.
  }
  return true;
}
