import type { HookPayload, StatuslineState } from "./interfaces/statusline.interface.js";

/**
 * The statusline's next action: one short line, the thing worth doing now, most urgent first. Uses only what
 * the render already has (cache forecast, context, runway, the top weekly finding). Pure and Node-free.
 */

/** Warn this long before the cache goes cold. */
export const COLD_SOON_S = 90;
/** Below this the $ is not worth an interruption. */
export const MIN_ACTION_USD = 0.05;
/** A cold re-write worth stopping for before the next prompt. */
export const COLD_ACTION_USD = 0.5;
/** Context past this is re-read every turn at a cost worth a /compact (the advisor's aim). */
export const DEEP_CONTEXT_TOKENS = 150_000;

/**
 * Claude Code's auto-compact trigger: window − min(max output, 20k) − 13k, so 167k on a 200k window, 367k on
 * a 400k one. Its own "% until auto-compact" countdown starts 20k before that.
 */
export const autoCompactAt = (windowTokens: number): number => windowTokens - 20_000 - 13_000;

/**
 * The auto-compact window: `/autocompact`, `autoCompactWindow`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, or the
 * per-model "auto" window (400k on Opus 5.5), capped at the model's window. The payload does not name it,
 * but `used_percentage` is the share of it (since Claude Code 2.1.337; before, of the model's window), so
 * tokens ÷ % gives it, snapped to 10k. The % is rounded, so the guess is rough on a small context and
 * close (±1%) by the time the trigger is near.
 * ponytail: `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` still compacts sooner unseen; no payload field carries it.
 */
export function compactWindow(context: HookPayload["context_window"]): number {
  const size = context?.context_window_size ?? 0;
  const tokens = context?.total_input_tokens ?? 0;
  const pct = context?.used_percentage ?? 0;
  if (size <= 0 || tokens <= 0 || pct <= 0) return size;
  const guess = Math.round((tokens * 100) / pct / 10_000) * 10_000;
  return Math.min(size, guess);
}
export const AUTO_COMPACT_SOON_TOKENS = 20_000;

const money = (usd: number): string => `$${usd.toFixed(2)}`;
const kTok = (tokens: number): string => `${String(Math.round(tokens / 1000))}k`;

export interface NextAction {
  readonly kind: "cold-soon" | "cold" | "auto-compact" | "deep" | "limits" | "habit";
  readonly text: string;
}

/** `cacheShown`: the cache part is on the statusline too, so the action leaves its countdown and $ to it. */
export function nextAction(
  payload: HookPayload,
  state: StatuslineState | null,
  cacheShown = false,
): NextAction | null {
  if (state === null) return null;
  const cache = state.cache;
  if (cache !== null) {
    const premium = cache.missPremiumUsd ?? 0;
    if (
      cache.warm &&
      cache.secondsUntilCold !== null &&
      cache.secondsUntilCold <= COLD_SOON_S &&
      premium >= MIN_ACTION_USD
    ) {
      return {
        kind: "cold-soon",
        text: cacheShown
          ? "send now or /compact before the cache goes cold"
          : `send now or /compact · cache cold in ${String(cache.secondsUntilCold)}s, then +${money(premium)}`,
      };
    }
    const cold = cache.nextColdUsd ?? 0;
    if (!cache.warm && cold >= COLD_ACTION_USD) {
      return {
        kind: "cold",
        text: "new task? /clear · same task? /compact first",
      };
    }
  }
  const tokens = payload.context_window?.total_input_tokens ?? 0;
  const windowTokens = compactWindow(payload.context_window);
  if (windowTokens > 0 && tokens > 0) {
    const at = autoCompactAt(windowTokens);
    if (tokens >= at - AUTO_COMPACT_SOON_TOKENS) {
      return {
        kind: "auto-compact",
        text: `/compact now, with a focus · auto-compact ${tokens >= at ? "next turn" : `in ${kTok(at - tokens)}`} (at ${kTok(at)})`,
      };
    }
  }
  if (tokens >= DEEP_CONTEXT_TOKENS && cache !== null && cache.nextWarmUsd >= MIN_ACTION_USD / 5) {
    return {
      kind: "deep",
      text: `/compact at the next break · ${kTok(tokens)} re-read each turn, ~${money(cache.nextWarmUsd)}`,
    };
  }
  const runway = state.runway;
  if (runway?.fiveHour?.verdict === "at-risk" || runway?.sevenDay?.verdict === "at-risk") {
    return {
      kind: "limits",
      text: "/model sonnet for routine steps · keep Opus for the hard ones",
    };
  }
  const coach = state.coach;
  if (coach) {
    const usd = coach.usd === null ? "" : ` · ~${money(coach.usd)}/${coach.window}`;
    const rising = coach.rising === true ? " · ▲ up on last week" : "";
    return { kind: "habit", text: `${coach.action ?? coach.title}${usd}${rising}` };
  }
  return null;
}
