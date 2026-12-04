# Store benchmark: a pure-code change, bare Claude Code vs `/spec`

A big change with no graphics: a virtual store as microservices (8 Node.js/TypeScript services, a message bus,
PostgreSQL and in-memory repositories), a React web app, docker compose, OpenAPI, and unit, contract and end-to-end
tests. The full prompt: [`prompt.txt`](prompt.txt).

Check (the run counts only if it passes): at least 8 service folders, a web app package file, an OpenAPI file under the project docs folder,
`docker compose config -q`, then `npm install`, `npm test` and `npm run build` pass.

## The three arms

| Label      | Prompt                       | Task sessions                                                                            |
| ---------- | ---------------------------- | ---------------------------------------------------------------------------------------- |
| `bare`     | the prompt                   | one session                                                                              |
| `spec`     | `/spec <prompt>`             | plan goes on into the tasks; fresh sessions only when `/spec` ends one                   |
| `spec-low` | `/spec --plan-only <prompt>` | the plan on Opus medium, then every task session on Opus low effort (`claude-effort.sh`) |

Same setup as `benchmarks/pelican-aaa/` (empty repo, `--setting-sources project,local --strict-mcp-config`, Opus).

## Reproduce

```sh
benchmarks/store/run.sh 1            # all arms; or: run.sh 1 bare / run.sh 1 spec spec-low
```

Run from a clean env (no proxy: `ANTHROPIC_BASE_URL` unset). Needs the `/spec` skill (`cc-spend init`), Node 22+, npm
and the docker CLI (no daemon). Budget per step: $60 bare, $40 spec.
