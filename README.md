# cursormax

Port of the [claudemax](https://github.com/waitdeadai/claudemax) power-user harness onto **Cursor Composer 2.5**'s headless surface — spec-driven, model-routed, max-parallel, independently verified.

Where claudemax drives Anthropic's Agent SDK `query()`, cursormax drives `cursor-agent -p --output-format stream-json` (process-per-leaf), so the same orchestrator — decompose → fan-out → blind verify → rollup — runs on Cursor's multi-model pool.

## Architecture

pnpm monorepo:

| Package | Role |
|---|---|
| `packages/cli` | `cmx` binary — `ask` / `run` (deepresearch → decompose → specqa → fanout → verify → rollup-verify) + router, classify, stream-parser, doctor, memory |
| `packages/agent-runner` | `AgentRunner` interface + a real `cursor-agent` spawner + a deterministic fake (makes the whole pipeline unit-testable offline) |
| `packages/router` | Multi-model leaf classifier — Composer 2.5 (exec) / Opus 4.7 (plan + verify) / GPT-5.5 (terminal-heavy) |
| `packages/stream-parser` | `cursor-agent` NDJSON event reader |
| `packages/pipeline` | The multispec run loop |
| `packages/memory` | JSONL transcript indexer |
| `packages/cursor-config` | `.cursor/{agents,commands,hooks,rules}` + `hooks.json` surface |

The `.cursor/` surface ships planner/executor/verifier agents (per-role models per §4b), `/cmax` `/opusolo` `/workflow` commands, and the ported dark-pattern command hooks (no-vibes, no-fake-cite, no-credential-leak, no-approval-sneak, no-aggregator-hallucination, no-silent-worker-success, mcp-gate).

## Model routing (Cursor pool, BYO-key for judgment)

Composer 2.5 executes the fan-out (the 80% of token volume, ~1/10 the cost); Opus 4.7 plans and blind-verifies (the two judgment ends); GPT-5.5 takes terminal-heavy leaves; Auto mode for trivia. Plan/verify can route via your own Anthropic key so they never touch the Cursor compute pool.

## Develop

```bash
pnpm install
pnpm -r typecheck
pnpm -r test     # runs fully offline via the fake AgentRunner — no cursor-agent needed
pnpm -r build
```

`cursor-agent` (Cursor's headless CLI, build ≥ feb-2026) is required only to drive real runs, not to build or test.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
