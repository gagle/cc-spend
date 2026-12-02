import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { localDateKey } from "./clock.js";
import { money } from "./live-render.js";
import { type DayRange, resolveRange } from "./report.js";
import { sessionFiles } from "./session-report.js";
import { listTranscripts, projectsDir } from "./transcript-index.js";
import { parseTurn, priceTurn } from "./transcript-parse.js";

/** One tool call the model made, from a `tool_use` block of an assistant transcript line. */
export interface ToolCall {
  readonly tool: string;
  readonly input: string; // the command for Bash, else the input as stable JSON
  readonly sessionId: string;
  readonly timestamp: string; // ISO
  readonly cwd: string;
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
  readonly usd: number; // estimate: each call's share of the response that made it
  readonly slots: ReadonlyArray<{
    readonly kind: SlotKind;
    readonly values: ReadonlyArray<string>;
  }>;
  readonly example: string;
}

export interface RepeatReport {
  readonly calls: number;
  readonly usd: number;
  readonly groups: ReadonlyArray<RepeatGroup>; // count ≥ min, costliest first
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
    return [
      {
        tool: block.name,
        input:
          block.name === "Bash" && typeof input.command === "string"
            ? input.command
            : stableJson(input),
        sessionId: text(entry.sessionId) || "unknown",
        timestamp: text(entry.timestamp),
        cwd: text(entry.cwd),
        turnKey,
      },
    ];
  });
}

export interface RepeatFilter {
  readonly since: string | null; // ISO: only calls at or after it
  readonly range: DayRange | null; // local days
  readonly project: string | null; // absolute: only calls whose cwd is in it
}

function keep(call: ToolCall, filter: RepeatFilter): boolean {
  if (filter.since !== null && !(call.timestamp >= filter.since)) return false;
  if (filter.range !== null) {
    const day = call.timestamp === "" ? "" : localDateKey(new Date(call.timestamp));
    if (day < filter.range.from || day > filter.range.to) return false;
  }
  if (filter.project !== null) {
    const rel = path.relative(filter.project, call.cwd);
    if (call.cwd === "" || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  }
  return true;
}

/** Groups the calls of these transcript lines by template; only groups seen `min` times or more. */
export function findRepeats(
  lines: Iterable<string>,
  filter: RepeatFilter,
  min: number,
): RepeatReport {
  const calls: Array<ToolCall> = [];
  const turnUsd = new Map<string, number>();
  for (const line of lines) {
    const found = parseToolCalls(line).filter((call) => keep(call, filter));
    if (found.length === 0) continue;
    calls.push(...found);
    const turn = parseTurn(line);
    if (turn === null || turnUsd.has(turn.key)) continue; // one line per content block, same usage
    const cost = priceTurn(turn);
    turnUsd.set(
      turn.key,
      cost === null
        ? 0
        : cost.input + cost.output + cost.cacheRead + cost.cacheWrite + cost.webSearch,
    );
  }
  const perTurn = new Map<string, number>();
  for (const call of calls) perTurn.set(call.turnKey, (perTurn.get(call.turnKey) ?? 0) + 1);
  const share = (call: ToolCall): number =>
    (turnUsd.get(call.turnKey) ?? 0) / (perTurn.get(call.turnKey) as number);

  interface Acc {
    tool: string;
    template: string;
    count: number;
    inputs: Set<string>;
    sessions: Set<string>;
    usd: number;
    slots: Array<{ kind: SlotKind; values: Set<string> }>;
    example: string;
  }
  const groups = new Map<string, Acc>();
  for (const call of calls) {
    const { template, params } = templateOf(call.tool, call.input);
    const key = `${call.tool}\0${template}`;
    const acc = groups.get(key) ?? {
      tool: call.tool,
      template,
      count: 0,
      inputs: new Set<string>(),
      sessions: new Set<string>(),
      usd: 0,
      slots: params.map(({ kind }) => ({ kind, values: new Set<string>() })),
      example: call.input,
    };
    acc.count += 1;
    acc.inputs.add(call.input);
    acc.sessions.add(call.sessionId);
    acc.usd += share(call);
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
      // a slot with one value is a constant of the script, not an input
      slots: acc.slots
        .filter((slot) => slot.values.size > 1)
        .map((slot) => ({
          kind: slot.kind,
          values: [...slot.values].slice(0, SLOT_VALUES).map((v) => clip(v, VALUE_CHARS)),
        })),
      example: clip(acc.example, EXAMPLE_CHARS),
    }))
    .sort((a, b) => b.usd - a.usd || b.count - a.count || a.template.localeCompare(b.template));
  return {
    calls: calls.length,
    usd: [...turnUsd.values()].reduce((sum, usd) => sum + usd, 0),
    groups: repeated,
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

export function* transcriptLines(files: ReadonlyArray<string>): Generator<string> {
  for (const file of files) yield* readFileSync(file, "utf8").split("\n");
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
  };
}

const GROUP_LINES = 15;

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
  }
  if (report.groups.length > GROUP_LINES) {
    out.push(`  … ${String(report.groups.length - GROUP_LINES)} more (--json for all)`);
  }
  out.push(
    "",
    "Each group is a candidate script: its <slots> are the inputs. A script runs without the model, so it costs no tokens.",
    "est.$ = each call's share of the response that made it (API-equivalent estimate).",
  );
  return out.join("\n");
}

/** What `cc-spend repeats` prints; throws on a bad scope. */
export function repeatsOutput(args: RepeatsArgs, now: Date, root?: string): string {
  const resolved = resolveRepeats(args, now, root);
  if (typeof resolved === "string") throw new Error(resolved);
  const report = findRepeats(transcriptLines(resolved.files), resolved.filter, args.min);
  return args.json
    ? JSON.stringify(repeatsJson(report, args, resolved.filter), null, 2)
    : formatRepeats(report, resolved.filter);
}
