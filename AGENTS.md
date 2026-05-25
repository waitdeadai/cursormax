# AGENTS.md — cursormax

Conventions every agent (Composer 2.5, Opus 4.7, GPT-5.5, or human) must
respect when working inside this repo. Read this top-to-bottom before
touching code. The CLI (`cursor-agent`) auto-loads `AGENTS.md` and
`CLAUDE.md`; treat this file as binding.

## 1. Source of truth

- The architectural source of truth is `cursormax-blueprint.md` (§1–§9).
- The completion contract lives in `SPEC.md`. Do not weaken its
  completion conditions; if they are wrong, escalate, do not edit.

## 2. Language & module shape

- TypeScript strict (`tsc --strict`). No `any` leakage at package
  boundaries. `noUncheckedIndexedAccess` is on; reflect that in code.
- ESM only. `"type": "module"` everywhere. NodeNext module resolution.
  Imports use the `.js` extension at runtime (TS compiles
  `from './x.js'` → `./x.js`).
- **No default exports** anywhere in `packages/` except the CLI binary
  entry `packages/cli/src/bin/cmx.ts`. Named exports only. Tooling
  configs (`vitest.config.ts`) that require a default for the runtime
  may use `const config = defineConfig(...); export { config as default };`.
- Errors thrown from the runner or pipeline must include the model id
  and the leaf id (`model=<id> leaf=<id>`) so failures can be traced
  back to the exact process/agent.

## 3. Layout

```
packages/
  cli/            # `cmx` binary + subcommands (ask, run, router, classify, …)
  agent-runner/   # AgentRunner interface + real cursor-agent spawner + fake
  stream-parser/  # cursor-agent NDJSON stream-json reader
  router/         # model router + leaf classifier (§4b of blueprint)
  memory/         # JSONL transcript indexer
  pipeline/       # deepresearch → decompose → specqa → fanout → verify → rollup
  cursor-config/  # validates .cursor/ surface (hooks.json, agents, commands)
.cursor/
  hooks.json      # 35 dark-patterns ported as command hooks
  hooks/*.sh      # deterministic executables
  agents/*.md     # planner / executor / verifier (model per role; IDE only)
  commands/*.md   # /cmax /opusolo /workflow
  rules/*.mdc     # always-on conventions (this file's enforceable subset)
```

## 4. Execution model (read this before adding fan-out code)

- The headless surface is `cursor-agent -p --force --output-format stream-json`.
- Fan-out is **process-per-leaf**: one OS process per DAG leaf, each
  with its own model, worktree, and stdio stream. Cursor's native
  subagents (`.cursor/agents/*.md`) are **IDE-only** and do not run in
  CLI/cloud (blueprint §7.7) — never delegate parallelism to them
  from headless code.
- The spawn is hidden behind `AgentRunner` so the entire pipeline is
  unit-testable without `cursor-agent` on PATH (use the deterministic
  fake).

## 5. Model routing (blueprint §4b)

| Role                     | Model               |
| ------------------------ | ------------------- |
| planner / decompose      | `claude-opus-4.7`   |
| spec QA                  | Opus or Composer    |
| exec (default)           | `composer-2.5`      |
| terminal-heavy           | `gpt-5.5`           |
| novel/security           | `claude-opus-4.7`   |
| blind verify / rollup    | `claude-opus-4.7`   |
| trivial (search/classify)| Auto mode (free)    |

`classify()` maps a leaf to `{exec | terminal | novel-security}`.
Planner and verifier should be served by Opus via BYO Anthropic key
so the Cursor pool is reserved for execution (blueprint §5).

## 6. Hook policy

`.cursor/hooks.json` declares **command hooks** only — Cursor does not
support prompt or agent hooks. Implement dark-patterns as
deterministic shell/Node scripts. Where semantic judgment is
unavoidable, document the LLM call explicitly in the hook source.

## 7. Repository scripts (root)

- `pnpm install --frozen-lockfile=false` — install / refresh.
- `pnpm -r typecheck` — strict typecheck across the workspace.
- `pnpm -r test` — run every package's test suite.
- `pnpm -r build` — emit `dist/` for every buildable package.
- `pnpm test` — scaffold meta-tests at the repo root.

All four must exit 0 on `main`. Each package must own at least one
passing test.

## 8. What not to do

- Do not introduce dependencies on `cursor-agent` at test time.
- Do not call out to external networks from unit tests.
- Do not weaken or skip a failing test to make CI green. Fix the cause.
- Do not bypass `.cursor/hooks.json`; if a hook is wrong, fix it.
