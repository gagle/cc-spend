import { isOperation } from "./interfaces/cli.interface.js";
import type { StatuslineInstallResult } from "./statusline-install.js";

// Every operation imports its modules lazily: the hot hidden modes (`--statusline-line`, `--refresh`) and
// the calendar notice must not pay for the init server, the installers or the calendar UI at startup.

const USAGE = `cc-spend <operation> [flags]

Operations:
  init              First-run setup: install the statusline and the /spec skill, pick work days and the
                    monthly cap
  statusline        Install/update the live usage statusline in ~/.claude/statusline.mjs (and update an
                    installed /spec skill)
  calendar          Open the live terminal calendar: stats, laboral days, day-$ edit (Team/Enterprise)
  settings          Arrange the statusline: which parts show, in what order, on how many lines
  uninstall         Remove the managed statusline (restore your previous settings.json statusLine) and
                    the /spec skill
  doctor            Check Node, Claude Code, the statusline, hooks, the /spec skill and every account's
                    files. --json
  report [period]   Where the $ went: total and trend, $ per day, what it paid for, a bar per row.
                    period: today | yesterday | week | month | <N>d | YYYY-MM | YYYY-MM-DD |
                    YYYY-MM-DD..YYYY-MM-DD (default week).
                    --by model|project|component|subagent|session|day, --json,
                    --account <key|unattributed>, --session <id> (one session's $ over time)
  insights          What to change to spend less, with $, why and the exact fix. --week (default) |
                    --month, --json, --rules (every rule explained), --snooze <rule> <N>d (0d clears),
                    --account <key>
  live              Real-time meters of every active session: $ by component, model and subagent, cache,
                    context, limits or budget. --once prints one frame, --json the advisor's data,
                    --session <id> only that session
  record            How you're doing: each habit against its target, last week and your start, and
                    what to fix next. Weeks start and end by themselves. --all (every week),
                    --month (month by month), --days <N> (next length), --json, --account <key>
  bench run <name>  Run one prompt headless (claude -p) under a label and keep every metric: $, tokens,
                    context, tools, skills, time. --label <l> --prompt <text> | --prompt-file <path>
                    (repeat for steps: each a new session in the same folder, summed), --until "<cmd>"
                    (repeat the last step until it passes), --next-prompt "<cmd>" (a repeated step's
                    prompt is its stdout, e.g. a /spec resume line), --max-steps <N> (10), --runs <N> (3),
                    --warmup <N> (1), --model <m>, --budget <$> (2 per step), --check "<cmd>" (must
                    pass), --env NAME=value, --claude <path>, --in-place, -- <claude args>.
                    --baseline <label>: repeat that label's prompt and flags (flags typed here win),
                    then compare; exit 1 when the change consumes more
  bench suite <name>
                    Shipped graded tasks (c1 small … c5 medium) on a shipped fixture repo, hidden checks;
                    each case a bench <name>.<case>. --label <l> (base), --arm direct|spec (direct; repeat
                    for both), --case <id> (repeat), --runs <N> (2, rounds interleaved, topped up),
                    --model <m> (sonnet), --budget <$> (3 per step), --max-steps <N> (8),
                    --baseline <l> (base), --env NAME=value, --claude <path>, -- <claude args>
  bench curve <name>
                    $ per run by task complexity for every label of a suite: table, x ÷ baseline,
                    /spec ÷ direct, ASCII chart. --baseline <l> (base), --json, --mermaid
  bench compare <name> [<a> <b>]
                    Did the change consume less? Medians, Δ, what changed, verdict. --json
  repeats [period]  Tool calls the model repeated (same or same shape): count, est. $, the inputs that
                    change. Each is a script to write, so the next run costs no tokens. Period as in
                    report (default week). --session <id> (repeat; no day filter), --since <ISO>,
                    --project <path>, --min <N> (2), --json

Flags:
  -h, --help        Print this help and exit
  -v, --version     Print the version and exit
`;

const EPHEMERAL_INSTALL =
  "This copy runs from a temporary npx/dlx cache, which is cleared later and would break the statusline.\nInstall it first: npm install -g @gllamas/cc-spend";

/** Installs point Claude Code at this copy's files: refuse a copy that will be deleted. */
async function assertPersistentInstall(): Promise<void> {
  const { isEphemeralInstall } = await import("./statusline-install.js");
  if (isEphemeralInstall()) throw new Error(EPHEMERAL_INSTALL);
}

function printUsage(): void {
  console.log(USAGE);
}

async function askYesNo(question: string): Promise<boolean> {
  const { defaultConfirm } = await import("./statusline-shared.js");
  return defaultConfirm(question);
}

/**
 * First-run setup, all in the terminal: install the statusline (it is what detects the plan and captures
 * spend) and the /spec skill, then — for a dollar-budget plan — offer Mon–Fri laboral days for this month and the next, and
 * open the calendar to adjust days and the cap. Pro/Max stop after the statusline.
 */
async function runInitOperation(): Promise<number> {
  await assertPersistentInstall();
  const [
    { accountKey, resolveActiveAccount },
    { loadConfig, saveConfig },
    { classifyHasSpendCap },
  ] = await Promise.all([import("./account.js"), import("./config.js"), import("./calc.js")]);
  const account = await resolveActiveAccount();
  const key = accountKey(account);
  console.log(`Account: ${account?.email ?? "default (no OAuth account)"}`);

  if (await askYesNo("Install/update the live usage statusline now? (recommended)")) {
    const { installStatusline } = await import("./statusline-install.js");
    console.log(
      formatStatuslineInstallMessage(await installStatusline(() => Promise.resolve(true))),
    );
  } else {
    const { installCaptureOnly } = await import("./statusline-capture-install.js");
    await installCaptureOnly();
  }

  if (
    await askYesNo(
      "Install/update the /spec skill? It plans a change as small tasks that resume after /clear. (recommended)",
    )
  ) {
    const { formatSkillInstallMessage, installSpecSkill } = await import("./skill-install.js");
    console.log(formatSkillInstallMessage(await installSpecSkill(() => Promise.resolve(true))));
  }

  const config = loadConfig(key);
  const planType = account?.organizationType ?? config.planType ?? null;
  const hasBudget = classifyHasSpendCap(planType) ?? config.hasSpendCap;
  if (hasBudget === false) {
    console.log(
      `No spend cap on this plan (${planType ?? "subscription"}) — nothing else to configure.`,
    );
    return 0;
  }
  if (hasBudget === undefined) {
    console.log(
      "Plan not detected yet. Start one Claude Code session, then run: cc-spend calendar",
    );
  }

  const { localYearMonth, nextYearMonth, weekdaysOf } = await import("./clock.js");
  const thisMonth = localYearMonth(new Date());
  const months = [thisMonth, nextYearMonth(thisMonth)];
  const unset = months.filter(
    ({ year, month }) => (config.laboralDays[String(year)]?.[String(month)] ?? []).length === 0,
  );
  if (
    unset.length > 0 &&
    (await askYesNo("Mark Monday–Friday as work days for this month and the next?"))
  ) {
    const laboralDays: Record<string, Record<string, ReadonlyArray<number>>> = structuredClone(
      config.laboralDays,
    );
    for (const { year, month } of unset) {
      laboralDays[String(year)] = {
        ...laboralDays[String(year)],
        [String(month)]: weekdaysOf(year, month),
      };
    }
    saveConfig(key, { ...config, laboralDays });
    console.log(
      "Saved. Adjust holidays and the monthly cap in the calendar (Space toggles a day, c sets the cap).",
    );
  }

  if (hasBudget === true && process.stdin.isTTY && process.stdout.isTTY) {
    const { runCalendarTui } = await import("./calendar-tui.js");
    return runCalendarTui(account);
  }
  return 0;
}

/** Shared between runInitOperation and runStatuslineOperation so both commands report installStatusline's
 * result the same way — a version transition tells apart a real upgrade from an already-current no-op. */
export function formatStatuslineInstallMessage(result: StatuslineInstallResult): string {
  if (!result.installed) return "Not installed — declined.";
  if (result.fromVersion === null) {
    const backupNote = result.backupPath
      ? ` Backed up previous settings.json to ${result.backupPath}.`
      : "";
    return `Installed (v${String(result.toVersion)}).${backupNote}`;
  }
  if (result.fromVersion === result.toVersion) {
    return `Statusline already up to date (v${result.toVersion}).`;
  }
  return `Updated statusline: v${result.fromVersion} → v${String(result.toVersion)}.`;
}

async function runStatuslineOperation(): Promise<number> {
  await assertPersistentInstall();
  const { installStatusline } = await import("./statusline-install.js");
  console.log(formatStatuslineInstallMessage(await installStatusline()));
  // A managed /spec skill updates with no prompt; a missing or foreign one stays as it is (init offers it).
  const { formatSkillInstallMessage, installSpecSkill } = await import("./skill-install.js");
  const skill = await installSpecSkill(() => Promise.resolve(false));
  if (skill.installed) console.log(formatSkillInstallMessage(skill));
  return 0;
}

/** `--account <key>` when given (checked), else the active account's key. */
async function accountFor(key: string | null, allowUnattributed: boolean): Promise<string> {
  if (key !== null) return knownAccount(key, allowUnattributed);
  const { accountKey, resolveActiveAccount } = await import("./account.js");
  return accountKey(await resolveActiveAccount());
}

/** `--account <key>` must name an account cc-spend has files for (or `unattributed` where allowed). */
async function knownAccount(key: string, allowUnattributed: boolean): Promise<string> {
  if (allowUnattributed && key === "unattributed") return key;
  const [{ existsSync, readdirSync }, path, { ACCOUNTS_DIR }] = await Promise.all([
    import("node:fs"),
    import("node:path"),
    import("./config.js"),
  ]);
  if (existsSync(path.join(ACCOUNTS_DIR, key))) return key;
  const known = existsSync(ACCOUNTS_DIR) ? readdirSync(ACCOUNTS_DIR) : [];
  if (allowUnattributed) known.push("unattributed");
  throw new Error(
    `Unknown account: ${key}\nKnown: ${known.length > 0 ? known.join(", ") : "none yet"}`,
  );
}

async function runUninstallOperation(): Promise<number> {
  const { uninstallStatusline } = await import("./statusline-install.js");
  const result = uninstallStatusline();
  console.log(
    result.removed
      ? `Removed the managed statusline.${result.restoredFrom ? ` Restored statusLine from ${result.restoredFrom}.` : " Removed statusLine from settings.json."}`
      : "Nothing to remove — the managed statusline is not installed.",
  );
  const { uninstallSpecSkill, SPEC_SKILL_DIR } = await import("./skill-install.js");
  if (uninstallSpecSkill()) console.log(`Removed the /spec skill from ${SPEC_SKILL_DIR}.`);
  return 0;
}

/** The calendar plans a dollar budget — only Team/Enterprise (or an unknown plan the hook already judged
 * to have one) gets the UI. Everyone else gets a notice, without loading the UI at all. */
async function runCalendarOperation(): Promise<number> {
  const [{ accountKey, resolveActiveAccount }, { loadConfig }, { classifyHasSpendCap }] =
    await Promise.all([import("./account.js"), import("./config.js"), import("./calc.js")]);
  const account = await resolveActiveAccount();
  const config = loadConfig(accountKey(account));
  const planType = account?.organizationType ?? config.planType ?? null;
  const classified = classifyHasSpendCap(planType);
  const hasBudget = classified ?? config.hasSpendCap;
  if (hasBudget !== true) {
    const { calendarUnavailableNotice, noticeStyle } = await import("./notice.js");
    console.log(
      calendarUnavailableNotice(
        noticeStyle(),
        planType,
        hasBudget === false ? "subscription" : "unknown",
      ),
    );
    return 0;
  }
  const { runCalendarTui } = await import("./calendar-tui.js");
  return runCalendarTui(account);
}

const HOOK_MODES = new Set([
  "--statusline-line",
  "--statusline",
  "--prompt-gate",
  "--model-switch",
  "--subagent-statusline",
  "--refresh",
]);

/**
 * `report`: catch the transcript index up (local files only), then print the table or JSON for the active
 * account. Also refreshes feed.json, so the mod sees the same numbers.
 */
async function runReportOperation(argv: ReadonlyArray<string>): Promise<number> {
  const report = await import("./report.js");
  const args = report.parseReportArgs(argv);
  if (typeof args === "string") throw new Error(`${args}\nUse --help for help.`);
  const color = process.stdout.isTTY && process.env.NO_COLOR === undefined;
  if (args.session !== null) {
    const sessionReport = await import("./session-report.js");
    const found = sessionReport.sessionFiles(args.session);
    if (typeof found === "string") throw new Error(found);
    const session = sessionReport.loadSessionModel(found.id, found.files);
    console.log(
      args.json
        ? JSON.stringify(sessionReport.sessionJson(session), null, 2)
        : sessionReport
            .renderSessionReport(session, color, process.stdout.columns || 80)
            .join("\n"),
    );
    return 0;
  }
  const now = new Date();
  const range = report.resolveRange(args.period, now);
  if (range === null) {
    throw new Error(`Unknown period: ${args.period}\nPeriods: ${report.PERIOD_FORMS}`);
  }
  const [{ catchUp }, { writeFeed }, config, limits] = await Promise.all([
    import("./transcript-index.js"),
    import("./refresh.js"),
    import("./config.js"),
    import("./limits-history.js"),
  ]);
  const key = await accountFor(args.account, true);
  if (process.stderr.isTTY) process.stderr.write("Reading new transcript lines…\r");
  if (!catchUp({ now })) console.error("Another index pass is running; numbers may lag.");
  if (key !== "unattributed") await writeFeed(key, now);
  const perPercent =
    key === "unattributed" ? null : limits.usdPerPercentWeek(config.loadLimitSamples(key), now);
  const built = report.buildReport(key, range, args.by, perPercent, now);
  console.log(args.json ? JSON.stringify(built, null, 2) : report.formatReport(built, { color }));
  return 0;
}

/** `insights`: catch up the index, rank the coach findings, refresh feed.json, print them. */
async function runInsightsOperation(argv: ReadonlyArray<string>): Promise<number> {
  const insights = await import("./insights.js");
  const args = insights.parseInsightsArgs(argv);
  if (typeof args === "string") throw new Error(`${args}\nUse --help for help.`);
  const now = new Date();
  const [{ catchUp }, { writeFeed }, config, { buildFeed }] = await Promise.all([
    import("./transcript-index.js"),
    import("./refresh.js"),
    import("./config.js"),
    import("./feed.js"),
  ]);
  const key = await accountFor(args.account, false);
  if (args.snooze) {
    const until = insights.snoozeRule(key, args.snooze.id, args.snooze.days, now);
    // stderr under --json, so stdout stays one JSON document
    (args.json ? console.error : console.log)(
      until ? `${args.snooze.id} snoozed until ${until}` : `${args.snooze.id} unsnoozed`,
    );
  }
  if (!catchUp({ now })) console.error("Another index pass is running; numbers may lag.");
  await writeFeed(key, now);
  const cfg = config.loadConfig(key);
  const usage = config.loadUsage(key, now);
  const feed = buildFeed(
    {
      accountKey: key,
      config: cfg,
      usage,
      samples: config.loadLimitSamples(key),
      api: config.loadApiCache(key),
      sessions: config.loadSessionsMap(key),
    },
    now,
  );
  const [{ loadRecords }, { trendName, trendReference, withTrends }] = await Promise.all([
    import("./record-store.js"),
    import("./record.js"),
  ]);
  const records = loadRecords(key);
  const advice = withTrends(
    insights.adviceFor(key, args.window, feed, cfg, usage, now),
    trendReference(records),
  );
  if (args.rules) {
    console.log(
      args.json
        ? JSON.stringify(insights.rulesWithFound(advice), null, 2)
        : insights.formatRules(advice, args.window),
    );
    return 0;
  }
  console.log(
    args.json
      ? JSON.stringify(advice, null, 2)
      : insights.formatInsights(
          advice,
          args.window,
          process.stdout.isTTY && process.env.NO_COLOR === undefined,
          trendName(records),
        ),
  );
  return 0;
}

/** `record`: catch up the index, move the records to today, print the live one, mark a closed one seen. */
async function runRecordOperation(argv: ReadonlyArray<string>): Promise<number> {
  const store = await import("./record-store.js");
  const args = store.parseRecordArgs(argv);
  if (typeof args === "string") throw new Error(`${args}\nUse --help for help.`);
  const now = new Date();
  const [{ catchUp }, { writeFeed }, record] = await Promise.all([
    import("./transcript-index.js"),
    import("./refresh.js"),
    import("./record.js"),
  ]);
  const key = await accountFor(args.account, false);
  if (!catchUp({ now })) console.error("Another index pass is running; numbers may lag.");
  const advanced = store.advanceRecord(key, now);
  const file = args.days === null ? advanced : { ...advanced, days: args.days };
  const color = process.stdout.isTTY && process.env.NO_COLOR === undefined;
  if (args.month) {
    // Months show no closed record, so the "record done" note stays; only a new --days is saved.
    if (args.days !== null) store.saveRecords(key, file);
    const months = store.monthView(key, now);
    console.log(
      args.json
        ? JSON.stringify(record.monthsJson(months), null, 2)
        : record.formatMonths(months, color),
    );
  } else {
    const { view, seen } = store.recordView(key, file, now);
    store.saveRecords(key, seen);
    await writeFeed(key, now); // clears the statusline's "record done" note
    if (args.json) console.log(JSON.stringify(record.recordJson(view), null, 2));
    else console.log(args.all ? record.formatAll(view, color) : record.formatRecord(view, color));
  }
  if (args.days !== null) {
    // stderr under --json, so stdout stays one JSON document
    (args.json ? console.error : console.log)(
      `${args.json ? "" : "\n"}The next record lasts ${String(args.days)} days.`,
    );
  }
  return 0;
}

export async function runCli(argv: ReadonlyArray<string>): Promise<number> {
  const { moveLegacyRootDir } = await import("./config.js");
  moveLegacyRootDir();
  const code = await dispatch(argv);
  // Hidden hook modes print to Claude Code, not a person; the render shows its own marker.
  if (!HOOK_MODES.has(argv[0] ?? "")) {
    const { listNewerFiles, NEWER_FILE_HINT } = await import("./config.js");
    if (listNewerFiles().length > 0) console.error(NEWER_FILE_HINT);
  }
  return code;
}

async function dispatch(argv: ReadonlyArray<string>): Promise<number> {
  if (argv[0] === "--statusline-line") {
    const { runStatuslineLine } = await import("./statusline.js");
    return runStatuslineLine();
  }
  if (argv[0] === "--statusline") {
    const { runStatuslineJson } = await import("./statusline.js");
    return runStatuslineJson();
  }
  if (argv[0] === "--prompt-gate") {
    const { runPromptGate } = await import("./prompt-gate.js");
    return runPromptGate();
  }
  if (argv[0] === "--model-switch") {
    const { runModelSwitch } = await import("./model-switch.js");
    return runModelSwitch();
  }
  if (argv[0] === "--subagent-statusline") {
    const { runSubagentStatusline } = await import("./subagent-line.js");
    return runSubagentStatusline();
  }
  if (argv[0] === "--refresh") {
    if (!argv[1]) throw new Error("--refresh needs an account key");
    const { runRefresh } = await import("./refresh.js");
    return runRefresh(argv[1]);
  }

  if (argv[0] === "-v" || argv[0] === "--version") {
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    console.log(pkg.version);
    return 0;
  }
  if (argv.includes("-h") || argv.includes("--help") || argv.length === 0) {
    printUsage();
    return 0;
  }

  const [operationArg, ...rest] = argv;
  if (!operationArg || !isOperation(operationArg)) {
    // operationArg can't actually be undefined here — argv.length === 0 already returned above — but
    // noUncheckedIndexedAccess can't express that invariant through a destructured rest element.
    /* v8 ignore next */
    throw new Error(`Unknown argument: ${operationArg ?? ""}\nUse --help for help.`);
  }

  if (operationArg === "report") return runReportOperation(rest);
  if (operationArg === "insights") return runInsightsOperation(rest);
  if (operationArg === "record") return runRecordOperation(rest);
  if (operationArg === "bench") {
    const [bench, run] = await Promise.all([import("./bench.js"), import("./bench-run.js")]);
    const args = bench.parseBenchArgs(rest);
    if (typeof args === "string") throw new Error(`${args}\nUse --help for help.`);
    if (args.kind === "compare") {
      console.log(run.compareBench(args));
      return 0;
    }
    if (args.kind === "curve") {
      console.log(run.curveBench(args));
      return 0;
    }
    if (args.kind === "suite") {
      const outcome = run.runSuite(args, (line) => {
        console.error(line);
      });
      console.log(outcome.report);
      return outcome.code;
    }
    if (args.baseline !== null) {
      const outcome = run.runAgainstBaseline(args, process.cwd(), (line) => {
        console.error(line);
      });
      console.log(outcome.report);
      return outcome.code;
    }
    return run.runBench(args, process.cwd(), (line) => {
      console.error(line);
    });
  }
  if (operationArg === "repeats") {
    const repeats = await import("./repeats.js");
    const args = repeats.parseRepeatsArgs(rest);
    if (typeof args === "string") throw new Error(`${args}\nUse --help for help.`);
    console.log(repeats.repeatsOutput(args, new Date()));
    return 0;
  }
  if (operationArg === "live") {
    const live = await import("./live-tui.js");
    const args = live.parseLiveArgs(rest);
    if (typeof args === "string") throw new Error(`${args}\nUse --help for help.`);
    return live.runLive(args);
  }
  // `doctor --json` is the one flag the plain operations take.
  const json = operationArg === "doctor" && rest.length === 1 && rest[0] === "--json";
  if (rest[0] !== undefined && !json) {
    throw new Error(`Unknown argument: ${rest[0]}\nUse --help for help.`);
  }

  switch (operationArg) {
    case "init":
      return runInitOperation();
    case "statusline":
      return runStatuslineOperation();
    case "calendar":
      return runCalendarOperation();
    case "settings": {
      const { runSettingsTui } = await import("./settings-tui.js");
      return runSettingsTui();
    }
    case "uninstall":
      return runUninstallOperation();
    case "doctor": {
      const { doctorReport } = await import("./doctor.js");
      const { text, code, checks } = await doctorReport();
      console.log(json ? JSON.stringify({ ok: code === 0, checks }, null, 2) : text);
      return code;
    }
  }
}
