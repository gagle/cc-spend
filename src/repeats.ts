import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { localDateKey } from "./clock.js";
import { money } from "./live-render.js";
import { cacheWriteRate, ratesFor, tokensCost } from "./pricing.js";
import { type DayRange, resolveRange } from "./report.js";
import { sessionFiles } from "./session-report.js";
import { listTranscripts, projectsDir } from "./transcript-index.js";
import { contextTokens, parseTurn, priceTurn, type Turn } from "./transcript-parse.js";

/** One tool call the model made, from a `tool_use` block of an assistant transcript line. */
export interface ToolCall {
  readonly id: string; // tool_use id: its tool_result carries it
  readonly tool: string;
  readonly input: string; // the command for Bash, else the input as stable JSON
  readonly sessionId: string;
  readonly timestamp: string; // ISO
  readonly cwd: string; // the session shell's folder when the call was made
  readonly dir: string; // the folder the call acts on (`callDir`)
  readonly repo: string | null; // the git repo holding `dir` (`repoOf`)
  readonly turnKey: string; // the response that made it (its $ is shared by its calls)
}

export type SlotKind = "str" | "id" | "path" | "sha" | "n";

/** A tool call with its literals replaced by slots: the calls with one template are one script with inputs. */
export interface Template {
  readonly template: string;
  readonly params: ReadonlyArray<{ readonly kind: SlotKind; readonly value: string }>;
}

export interface RepeatGroup {
  readonly tool: string;
  readonly template: string;
  readonly count: number;
  readonly variants: number; // distinct exact inputs: 1 = the same call again and again
  readonly sessions: number;
  readonly usd: number; // estimate: each call's share of the response that made it + resultUsd
  readonly resultUsd: number; // estimate: the next response taking in the call's result
  readonly slots: ReadonlyArray<{
    readonly kind: SlotKind;
    readonly values: ReadonlyArray<string>;
  }>;
  readonly example: string;
  readonly repos: ReadonlyArray<{ readonly repo: string | null; readonly count: number }>; // most calls first
}

/** Calls made one after the other again and again (in one transcript): one script for the whole routine. */
export interface RepeatSequence {
  readonly steps: ReadonlyArray<{ readonly tool: string; readonly template: string }>;
  readonly count: number; // occurrences that do not overlap
  readonly usd: number; // the step calls' est.$ of those occurrences
}

export interface RepeatReport {
  readonly calls: number;
  readonly usd: number;
  readonly groups: ReadonlyArray<RepeatGroup>; // count ≥ min, costliest first
  readonly sequences: ReadonlyArray<RepeatSequence>; // count ≥ min, maximal only, costliest first
}

const SLOT_VALUES = 5; // sample values kept per slot
const EXAMPLE_CHARS = 160;
const VALUE_CHARS = 60;
const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

// One pass, first alternative wins: a quoted string swallows the paths and numbers inside it.
const LITERAL_RE = new RegExp(
  [
    String.raw`(?<str>'[^']*'|"(?:[^"\\]|\\.)*")`,
    String.raw`(?<id>\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b)`,
    String.raw`(?<path>(?:~|\.{1,2})?(?:\/[\w.@+-]+)+\/?|[\w.@+-]+(?:\/[\w.@+-]+)+\/?)`,
    String.raw`(?<sha>\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b)`,
    String.raw`(?<n>\b\d+(?:\.\d+)?\b)`,
  ].join("|"),
  "gi",
);

/** Bash commands become templates (paths, numbers, SHAs, ids, quoted strings → slots). Every other tool keeps
 * its exact input: a template of `Read <path>` would put every read in one group. */
export function templateOf(tool: string, input: string): Template {
  if (tool !== "Bash") return { template: input, params: [] };
  const params: Array<{ kind: SlotKind; value: string }> = [];
  const template = input
    .replace(LITERAL_RE, (match: string, ...rest: Array<unknown>) => {
      const groups = rest.at(-1) as Record<SlotKind, string | undefined>;
      const kind = (Object.keys(groups) as Array<SlotKind>).find(
        (name) => groups[name] !== undefined,
      ) as SlotKind;
      params.push({ kind, value: match });
      return `<${kind}>`;
    })
    .replace(/\s+/g, " ")
    .trim();
  return { template, params };
}

const stableJson = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner,
  );

// a Map, not an object: a command named `constructor` must not find Object.prototype
const DIR_FLAGS: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
  ["git", ["-C"]],
  ["pnpm", ["-C", "--dir"]],
  ["npm", ["--prefix"]],
]);

/** The folder a call acts on (D14). Bash: from `cwd`, each `cd <p>` moves it and `git -C`, `pnpm -C|--dir`,
 * `npm --prefix` name it; the last one wins. File tools: the folder of `file_path`, `notebook_path` or `path`.
 * Else `cwd`. ponytail: split on `&&` `;` `||` and blanks, no subshell, pushd, quoted blanks or `$VAR` (kept as
 * is); a full shell parser if misattribution shows up. */
export function callDir(
  tool: string,
  input: Readonly<Record<string, unknown>>,
  cwd: string,
  home: string,
): string {
  const resolve = (from: string, raw: string): string | null => {
    const p = raw.replace(/^(['"])(.*)\1$/, "$2");
    if (p.includes("$") || p.includes("`")) return null;
    if (p === "~" || p.startsWith("~/")) return path.join(home, p.slice(1));
    return path.resolve(from, p);
  };
  if (tool !== "Bash") {
    const file = input.file_path ?? input.notebook_path;
    const target = typeof file === "string" && file !== "" ? path.dirname(file) : input.path;
    if (typeof target !== "string" || target === "") return cwd;
    // no cwd: a relative path has no base (path.resolve would use this process's folder)
    return cwd === "" && !path.isAbsolute(target) ? "" : path.resolve(cwd, target);
  }
  if (typeof input.command !== "string" || cwd === "") return cwd;
  let dir = cwd;
  let acts = cwd;
  for (const segment of input.command.split(/&&|\|\||;/)) {
    const words = segment.trim().split(/\s+/);
    if (words[0] === "cd") {
      dir = words[1] === undefined ? home : (resolve(dir, words[1]) ?? dir);
      acts = dir;
      continue;
    }
    const flags = DIR_FLAGS.get(words[0] as string) ?? [];
    const at = words.findIndex((word) => flags.includes(word));
    const target = at > 0 ? words[at + 1] : undefined;
    if (target !== undefined) acts = resolve(dir, target) ?? acts;
  }
  return acts;
}

const repoCache = new Map<string, string | null>();

/** The nearest folder at or above `dir` holding `.git` (a folder, or a file in a worktree); none → null.
 * ponytail: read from disk at scan time and memoized, so a repo moved or deleted since reads as null. */
export function repoOf(dir: string): string | null {
  if (dir === "") return null;
  const cached = repoCache.get(dir);
  if (cached !== undefined) return cached;
  const parent = path.dirname(dir);
  const repo = existsSync(path.join(dir, ".git")) ? dir : parent === dir ? null : repoOf(parent);
  repoCache.set(dir, repo);
  return repo;
}

/** The `tool_use` blocks of one transcript line; anything else → none. */
export function parseToolCalls(line: string): ReadonlyArray<ToolCall> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return [];
  }
  if (parsed === null || typeof parsed !== "object") return [];
  const entry = parsed as Record<string, unknown>;
  const message = entry.message as Record<string, unknown> | undefined;
  if (entry.type !== "assistant" || !Array.isArray(message?.content)) return [];
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  const turnKey = `${text(entry.requestId)}|${text(message.id) || text(entry.uuid)}`;
  return (message.content as Array<Record<string, unknown> | null>).flatMap((block) => {
    if (block?.type !== "tool_use" || typeof block.name !== "string") return [];
    const input = (block.input ?? {}) as Record<string, unknown>;
    const dir = callDir(block.name, input, text(entry.cwd), homedir());
    return [
      {
        id: text(block.id),
        tool: block.name,
        input:
          block.name === "Bash" && typeof input.command === "string"
            ? input.command
            : stableJson(input),
        sessionId: text(entry.sessionId) || "unknown",
        timestamp: text(entry.timestamp),
        cwd: text(entry.cwd),
        dir,
        repo: repoOf(dir),
        turnKey,
      },
    ];
  });
}

export interface RepeatFilter {
  readonly since: string | null; // ISO: only calls at or after it
  readonly range: DayRange | null; // local days
  readonly project: string | null; // absolute: only calls whose repo (else dir) is in it
}

function keep(call: ToolCall, filter: RepeatFilter): boolean {
  if (filter.since !== null && !(call.timestamp >= filter.since)) return false;
  if (filter.range !== null) {
    const day = call.timestamp === "" ? "" : localDateKey(new Date(call.timestamp));
    if (day < filter.range.from || day > filter.range.to) return false;
  }
  if (filter.project !== null) {
    const where = call.repo ?? call.dir;
    const rel = path.relative(filter.project, where);
    if (where === "" || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  }
  return true;
}

/** The `tool_result` blocks of one user transcript line: tool_use id → length of the result's content. */
export function parseToolResults(line: string): ReadonlyArray<readonly [string, number]> {
  if (!line.includes('"tool_result"')) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return [];
  }
  const message = (parsed as { message?: { content?: unknown } } | null)?.message;
  if (!Array.isArray(message?.content)) return [];
  return (message.content as Array<Record<string, unknown> | null>).flatMap((block) =>
    block?.type === "tool_result" && typeof block.tool_use_id === "string"
      ? [
          [
            block.tool_use_id,
            typeof block.content === "string"
              ? block.content.length
              : JSON.stringify(block.content ?? "").length,
          ] as const,
        ]
      : [],
  );
}

/** $ for the tokens the next response pays to take in this response's tool results (D12): the context growth
 * past this response's own output, at the next model's 5m cache-write rate. Last response or no growth → 0. */
function resultCost(turn: Turn, next: Turn | undefined): number {
  if (next === undefined) return 0;
  const grown = contextTokens(next) - contextTokens(turn) - turn.output;
  const rates = ratesFor(next.model, next.fast, contextTokens(next), next.usOnly);
  return grown > 0 && rates !== null ? tokensCost(grown, cacheWriteRate(rates, "5m")) : 0;
}

const SEQUENCE_MAX = 4;

/** Maximal call sequences (2..4 steps, not all one call) seen `min` times or more without overlap, per file. */
function findSequences(
  files: ReadonlyArray<ReadonlyArray<ToolCall>>,
  keyOf: (call: ToolCall) => string,
  usdOf: (call: ToolCall) => number,
  min: number,
): Array<RepeatSequence> {
  const out: Array<RepeatSequence> = [];
  const reported: Array<{ file: number; start: number; end: number }> = [];
  for (let n = SEQUENCE_MAX; n >= 2; n--) {
    const found = new Map<
      string,
      { steps: Array<ToolCall>; at: Array<{ file: number; start: number }>; usd: number }
    >();
    files.forEach((calls, file) => {
      const keys = calls.map(keyOf);
      const nextFree = new Map<string, number>(); // per sequence: first index after its last occurrence
      for (let start = 0; start + n <= keys.length; start++) {
        const gram = keys.slice(start, start + n);
        if (gram.every((key) => key === gram[0])) continue; // one call repeated: already a group
        const id = gram.join("\u0001");
        if ((nextFree.get(id) ?? 0) > start) continue; // overlaps the previous occurrence
        nextFree.set(id, start + n);
        const steps = calls.slice(start, start + n);
        const acc = found.get(id) ?? { steps, at: [], usd: 0 };
        acc.at.push({ file, start });
        acc.usd += steps.reduce((sum, call) => sum + usdOf(call), 0);
        found.set(id, acc);
      }
    });
    // ponytail: O(occurrences × reported) containment scan; an interval index if reports grow large
    const kept = [...found.values()].filter(
      (acc) =>
        acc.at.length >= min &&
        !acc.at.every(({ file, start }) =>
          reported.some((r) => r.file === file && r.start <= start && start + n <= r.end),
        ),
    );
    for (const acc of kept) {
      reported.push(...acc.at.map(({ file, start }) => ({ file, start, end: start + n })));
      out.push({
        steps: acc.steps.map((call) => ({
          tool: call.tool,
          template: templateOf(call.tool, call.input).template,
        })),
        count: acc.at.length,
        usd: acc.usd,
      });
    }
  }
  return out.sort((a, b) => b.usd - a.usd || b.count - a.count);
}

/** Groups the calls of these transcripts (one line list per file) by template; only groups seen `min` times
 * or more. */
export function findRepeats(
  files: Iterable<Iterable<string>>,
  filter: RepeatFilter,
  min: number,
): RepeatReport {
  const calls: Array<ToolCall> = [];
  const perFile: Array<ReadonlyArray<ToolCall>> = [];
  const turnUsd = new Map<string, number>();
  const resultUsd = new Map<ToolCall, number>();
  for (const lines of files) {
    const turns = new Map<string, Turn>(); // file order; one line per content block, same usage
    const resultChars = new Map<string, number>();
    const fileCalls: Array<ToolCall> = [];
    for (const line of lines) {
      const turn = parseTurn(line);
      if (turn !== null && !turns.has(turn.key)) turns.set(turn.key, turn);
      for (const [id, chars] of parseToolResults(line)) resultChars.set(id, chars);
      fileCalls.push(...parseToolCalls(line).filter((call) => keep(call, filter)));
    }
    const byTurn = new Map<string, Array<ToolCall>>();
    for (const call of fileCalls)
      byTurn.set(call.turnKey, [...(byTurn.get(call.turnKey) ?? []), call]);
    const order = [...turns.values()];
    order.forEach((turn, i) => {
      const own = byTurn.get(turn.key);
      if (own === undefined) return;
      const cost = priceTurn(turn);
      turnUsd.set(
        turn.key,
        cost === null
          ? 0
          : cost.input + cost.output + cost.cacheRead + cost.cacheWrite + cost.webSearch,
      );
      // split by result length: a long result is most of what the next response takes in
      const usd = resultCost(turn, order[i + 1]);
      const chars = own.map((call) => resultChars.get(call.id) ?? 0);
      const total = chars.reduce((sum, n) => sum + n, 0);
      own.forEach((call, k) =>
        resultUsd.set(call, total === 0 ? usd / own.length : (usd * (chars[k] as number)) / total),
      );
    });
    calls.push(...fileCalls);
    perFile.push(fileCalls);
  }
  const perTurn = new Map<string, number>();
  for (const call of calls) perTurn.set(call.turnKey, (perTurn.get(call.turnKey) ?? 0) + 1);
  const share = (call: ToolCall): number =>
    (turnUsd.get(call.turnKey) ?? 0) / (perTurn.get(call.turnKey) as number);
  const resultOf = (call: ToolCall): number => resultUsd.get(call) ?? 0;
  const keyOf = (call: ToolCall): string =>
    `${call.tool}\0${templateOf(call.tool, call.input).template}`;

  interface Acc {
    tool: string;
    template: string;
    count: number;
    inputs: Set<string>;
    sessions: Set<string>;
    usd: number;
    resultUsd: number;
    slots: Array<{ kind: SlotKind; values: Set<string> }>;
    example: string;
    repos: Map<string | null, number>;
  }
  const groups = new Map<string, Acc>();
  for (const call of calls) {
    const { template, params } = templateOf(call.tool, call.input);
    const key = keyOf(call);
    const acc = groups.get(key) ?? {
      tool: call.tool,
      template,
      count: 0,
      inputs: new Set<string>(),
      sessions: new Set<string>(),
      usd: 0,
      resultUsd: 0,
      slots: params.map(({ kind }) => ({ kind, values: new Set<string>() })),
      example: call.input,
      repos: new Map<string | null, number>(),
    };
    acc.count += 1;
    acc.repos.set(call.repo, (acc.repos.get(call.repo) ?? 0) + 1);
    acc.inputs.add(call.input);
    acc.sessions.add(call.sessionId);
    acc.usd += share(call) + resultOf(call);
    acc.resultUsd += resultOf(call);
    params.forEach(({ value }, i) => (acc.slots[i] as { values: Set<string> }).values.add(value));
    groups.set(key, acc);
  }
  const repeated = [...groups.values()]
    .filter((acc) => acc.count >= min)
    .map((acc): RepeatGroup => ({
      tool: acc.tool,
      template: acc.template,
      count: acc.count,
      variants: acc.inputs.size,
      sessions: acc.sessions.size,
      usd: acc.usd,
      resultUsd: acc.resultUsd,
      // a slot with one value is a constant of the script, not an input
      slots: acc.slots
        .filter((slot) => slot.values.size > 1)
        .map((slot) => ({
          kind: slot.kind,
          values: [...slot.values].slice(0, SLOT_VALUES).map((v) => clip(v, VALUE_CHARS)),
        })),
      example: clip(acc.example, EXAMPLE_CHARS),
      repos: [...acc.repos]
        .map(([repo, count]) => ({ repo, count }))
        .sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.usd - a.usd || b.count - a.count || a.template.localeCompare(b.template));
  return {
    calls: calls.length,
    usd: [...turnUsd.values()].reduce((sum, usd) => sum + usd, 0),
    groups: repeated,
    sequences: findSequences(perFile, keyOf, (call) => share(call) + resultOf(call), min),
  };
}

export interface RepeatsArgs {
  readonly period: string | null; // null: week, or no day filter with --session
  readonly sessions: ReadonlyArray<string>;
  readonly since: string | null;
  readonly project: string | null;
  readonly min: number;
  readonly json: boolean;
}

/** `repeats [period] [--session <id>]… [--since <ISO>] [--project <path>] [--min <N>] [--json]`. */
export function parseRepeatsArgs(argv: ReadonlyArray<string>): RepeatsArgs | string {
  let period: string | null = null;
  const sessions: Array<string> = [];
  let since: string | null = null;
  let project: string | null = null;
  let min = 2;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--json") json = true;
    else if (arg === "--session") {
      const id = argv[++i] ?? "";
      if (id === "") return "--session needs a session id (or its first characters)";
      sessions.push(id);
    } else if (arg === "--since") {
      since = argv[++i] ?? "";
      if (Number.isNaN(Date.parse(since)))
        return "--since needs an ISO time (2026-11-28T09:00:00Z)";
      since = new Date(since).toISOString();
    } else if (arg === "--project") {
      project = argv[++i] ?? "";
      if (project === "") return "--project needs a folder";
      project = path.resolve(project);
    } else if (arg === "--min") {
      min = Number(argv[++i]);
      if (!Number.isInteger(min) || min < 2) return "--min needs a whole number ≥ 2";
    } else if (!arg.startsWith("-") && period === null) period = arg;
    else return `Unknown repeats argument: ${arg}`;
  }
  return { period, sessions, since, project, min, json };
}

/** The transcripts to scan and the filter, or an error message. */
export function resolveRepeats(
  args: RepeatsArgs,
  now: Date,
  root: string = projectsDir(),
): { readonly files: ReadonlyArray<string>; readonly filter: RepeatFilter } | string {
  const period = args.period ?? (args.sessions.length > 0 ? null : "week");
  const range = period === null ? null : resolveRange(period, now);
  if (period !== null && range === null) return `Unknown period: ${period}`;
  let files: ReadonlyArray<string>;
  if (args.sessions.length > 0) {
    const found: Array<string> = [];
    for (const prefix of args.sessions) {
      const match = sessionFiles(prefix, root);
      if (typeof match === "string") return match;
      found.push(...match.files);
    }
    files = found;
  } else {
    // No session → a period. A transcript last written before its first day holds none of its calls.
    const from = new Date(`${(range as DayRange).from}T00:00:00`).getTime();
    files = listTranscripts(root).filter((file) => statSync(file).mtimeMs >= from);
  }
  return { files, filter: { since: args.since, range, project: args.project } };
}

export function* transcriptFiles(files: ReadonlyArray<string>): Generator<ReadonlyArray<string>> {
  for (const file of files) yield readFileSync(file, "utf8").split("\n");
}

export function repeatsJson(
  report: RepeatReport,
  args: RepeatsArgs,
  filter: RepeatFilter,
): Record<string, unknown> {
  return {
    range: filter.range,
    sessions: args.sessions,
    since: args.since,
    project: args.project,
    min: args.min,
    calls: report.calls,
    usd: report.usd,
    groups: report.groups,
    sequences: report.sequences,
  };
}

const GROUP_LINES = 15;
const SEQUENCE_LINES = 10;

export function formatRepeats(report: RepeatReport, filter: RepeatFilter): string {
  const scope = [
    filter.range?.label,
    filter.since === null ? undefined : `since ${filter.since}`,
    filter.project ?? undefined,
  ].filter((part): part is string => part !== undefined);
  const out = [
    `Repeated operations${scope.length > 0 ? ` · ${scope.join(" · ")}` : ""}`,
    `${String(report.calls)} tool calls, ${money(report.usd)} in the responses that made them · ${String(report.groups.length)} repeat`,
  ];
  if (report.groups.length === 0)
    return [...out, "Nothing repeats: no script to write."].join("\n");
  out.push("", "     ×    est.$  tool  template");
  for (const group of report.groups.slice(0, GROUP_LINES)) {
    out.push(
      `  ${String(group.count).padStart(4)}  ${money(group.usd).padStart(7)}  ${group.tool}  ${clip(group.template, EXAMPLE_CHARS)}`,
    );
    for (const slot of group.slots) {
      out.push(`                 <${slot.kind}>: ${slot.values.join(", ")}`);
    }
    const [only] = group.repos;
    if (group.repos.length > 1 || (only !== undefined && only.repo !== filter.project)) {
      const named = group.repos.map(({ repo, count }) =>
        group.repos.length > 1 ? `${repo ?? "no repo"} (${String(count)})` : (repo ?? "no repo"),
      );
      out.push(`                 ${group.repos.length > 1 ? "repos" : "repo"} ${named.join(", ")}`);
    }
  }
  if (report.groups.length > GROUP_LINES) {
    out.push(`  … ${String(report.groups.length - GROUP_LINES)} more (--json for all)`);
  }
  if (report.sequences.length > 0) {
    out.push("", "Repeated sequences", "     ×    est.$  steps");
    for (const sequence of report.sequences.slice(0, SEQUENCE_LINES)) {
      const steps = sequence.steps.map(
        (step) => `${step.tool} ${clip(step.template, VALUE_CHARS)}`,
      );
      out.push(
        `  ${String(sequence.count).padStart(4)}  ${money(sequence.usd).padStart(7)}  ${steps.join(" → ")}`,
      );
    }
    if (report.sequences.length > SEQUENCE_LINES) {
      out.push(`  … ${String(report.sequences.length - SEQUENCE_LINES)} more (--json for all)`);
    }
  }
  out.push(
    "",
    "Each group is a candidate script: its <slots> are the inputs. A script runs without the model, so it costs no tokens. A sequence is one script for the whole routine.",
    "est.$ = each call's share of the response that made it + the next response taking in its result (API-equivalent estimate).",
  );
  return out.join("\n");
}

/** What `cc-spend repeats` prints; throws on a bad scope. */
export function repeatsOutput(args: RepeatsArgs, now: Date, root?: string): string {
  const resolved = resolveRepeats(args, now, root);
  if (typeof resolved === "string") throw new Error(resolved);
  const report = findRepeats(transcriptFiles(resolved.files), resolved.filter, args.min);
  return args.json
    ? JSON.stringify(repeatsJson(report, args, resolved.filter), null, 2)
    : formatRepeats(report, resolved.filter);
}
