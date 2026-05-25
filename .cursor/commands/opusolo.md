---
name: opusolo
description: Max-effectiveness cursormax umbrella. Routes every phase — planning, decomposition, execution, verification — to Claude Opus 4.7. Use for novel domains, security work, or anywhere a ceiling matters more than cost.
---

# /opusolo — Opus for everything

Same pipeline as `/cmax`, but the router is overridden so every leaf runs on
`claude-opus-4.7` regardless of classification. Use when:

- The domain is unfamiliar enough that you do not yet trust Composer's
  ceiling on it.
- The work touches auth, payments, crypto, or anything where a quiet wrong
  answer is expensive.
- You explicitly want the highest reliability on a one-shot run and the cost
  is acceptable.

Usage:

```
/opusolo <goal description>
```

Operational notes:

- Routes through your BYO Anthropic key when configured, otherwise burns the
  Cursor compute pool. Opus runs roughly 10× a base request on the pool —
  check your spend limit before kicking off a large fanout.
- Hooks fire identically to `/cmax`; the `# LLM-CALL` hooks still use a cheap
  model (composer-2-fast) for the semantic checks themselves so they do not
  multiply Opus spend.
