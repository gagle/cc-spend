# 2026-11-28 - Repeats: each call belongs to the repo it acts on

## Status

Accepted. Builds on [2026-11-28-repeats.md](./2026-11-28-repeats.md), which filtered `--project` on the line `cwd`.

## Context

A transcript line's `cwd` is the session shell's folder, and `cd` carries over between calls. A scan of local
transcripts on 2026-11-28 found sessions with more than one `cwd` and about 29 % of Bash calls aimed at another
folder (`cd /…`, `git -C`). `repeats --project` and the `/spec` automations then named the wrong repo, and an
accepted script would go to the wrong place.

## Decision

- Each call gets `dir`, the folder it acts on (`callDir`): Bash starts at `cwd`, splits on `&&` `;` `||`; `cd <p>`
  moves the folder (relative → joined, `~` → home, `$VAR` → unchanged), `git -C`, `pnpm -C|--dir`, `npm --prefix`
  name the folder of that part; the last one wins. File tools: the folder of `file_path` / `notebook_path`, or
  `path`. Else `cwd`.
- `repo` = nearest folder at or above `dir` holding `.git` (folder or worktree file), memoized; none → null.
- `--project` matches `repo` (else `dir`) inside the project. The group key does not change; each group gets
  `repos[{ repo, count }]` (JSON), a text line when the group spans several repos or its repo is not `--project`,
  and the `/spec` automations line ends with `· repo <path>`.

## Options considered

| Option                 | Why not / why                                              |
| ---------------------- | ---------------------------------------------------------- |
| Line `cwd` only        | About 29 % of Bash calls act elsewhere                     |
| Full shell parser      | A dependency or much code for rare forms                   |
| Repo per sequence step | A sequence is found per file; its steps' repos add nothing |

## Consequences

Heuristic: no subshell, `pushd`, quoted blanks or variables. The repo is read from disk at scan time, so a repo
moved or deleted since reads as null.

## Verification

`src/repeats.spec.ts`, `spec-tool.mjs --self-test`, manual test plan V6.
