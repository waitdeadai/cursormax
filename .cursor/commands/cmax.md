---
name: cmax
description: Default cursormax umbrella. Runs the full pipeline (deepresearch → decompose → specqa → fanout → verify → rollup-verify) over a goal. Opus for planning + verification, Composer 2.5 for execution, GPT-5.5 for terminal-heavy leaves.
---

# /cmax — the fat umbrella

Invokes `cmx run` against the supplied goal. Auto-decomposes into sub-Specs
and fans out one `cursor-agent -p` process per leaf, then verifies blind with
a fresh Opus process.

Usage:

```
/cmax <goal description>
```

What it does:

1. **deepresearch** — Composer 2.5 + web search produces a source-cited brief.
2. **decompose** — Opus 4.7 (BYO Anthropic key) emits 2–12 sub-Specs and a DAG.
3. **specqa** — every completion condition gets a mechanically-checkable
   verifyHint or the run is blocked.
4. **fanout** — one `cursor-agent -p` per leaf, model chosen by `cmx route`:
   - `exec` → composer-2.5
   - `terminal` → gpt-5.5
   - `novel-security` → claude-opus-4.7
5. **verify** — per-leaf blind verifier.
6. **rollup-verify** — single Opus process re-reads the whole repo blind and
   re-checks every completion condition.

If you only need plan + execution without research, use `/workflow`. If you
want Opus for the entire pipeline (cost-be-damned mode), use `/opusolo`.
