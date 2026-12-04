# 2026-11-25 - init no longer asks for a 1h prompt cache

## Status

Accepted

## Context

`init` asked "Keep the prompt cache 1 hour instead of 5 minutes?" and wrote `"promptCacheTtl": "1h"` to
`~/.claude/settings.json`. Claude Code 2.1.325 describes the setting as: "Unset = automatic: 1 hour on a Claude
subscription within its usage limits, 5 minutes on an API key, Bedrock, Vertex or Foundry." `adrs/2026-11-15-cache-what-ifs.md`
already found the question came before any data and nothing checked that 1h pays.

## Decision

`init` does not ask and does not write `promptCacheTtl`. The `promptCacheTtl` / `setPromptCacheTtl` helpers are gone.
The advice that names the setting (rule R13, the live advisor) stays: it fires only where data shows 1h pays.

## Options considered

| Option                     | Why not / why                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| keep the question          | on a subscription it pins what Claude Code already does, and stops Claude Code's automatic switch to 5m past the usage limits |
| ask only for API-key users | cc-spend cannot tell at install time whether 1h pays; R13 tells once there is data                                            |
| remove it                  | chosen: one question fewer, Claude Code's default kept                                                                        |

## Consequences

Existing `promptCacheTtl` values written by older `init` runs stay in settings.json; cc-spend does not remove them.

## Verification

`src/cli.spec.ts` `init` cases: three prompts (statusline, /spec skill, work days), no settings.json TTL write.
