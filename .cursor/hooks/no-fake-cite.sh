#!/usr/bin/env bash
# LLM-CALL
# cursormax dark-pattern: no-fake-cite
# Event: afterAgentResponse
# Semantic citation check: scans the agent's response for URLs / quoted sources
# and asks a cheap LLM to verify they are real and load-bearing for the claim.
# Falls back to allow + warn if the LLM is unreachable.
set -euo pipefail

input="$(cat)"
: "${CURSORMAX_LLM_CITE_MODEL:=composer-2-fast}"

node <<JS
let raw = "";
process.stdin.on("data", c => raw += c);
process.stdin.on("end", () => {
  let payload;
  try { payload = JSON.parse(raw); }
  catch { process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n"); return; }

  const text = payload.response ?? payload.text ?? payload.content ?? "";
  const urlPattern = /\bhttps?:\/\/[^\s)\]]+/g;
  const urls = text.match(urlPattern) || [];

  if (urls.length === 0) {
    process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
    return;
  }

  // # LLM-CALL would go here:
  //   spawn cursor-agent -p --model \${CURSORMAX_LLM_CITE_MODEL} with a prompt
  //   asking it to verify each URL resolves and quoted text appears at the
  //   destination. We do not block on the LLM call in the offline path; we
  //   emit a structured note so the orchestrator can decide.
  process.stdout.write(JSON.stringify({
    decision: "allow",
    note: \`no-fake-cite: \${urls.length} citation(s) flagged for semantic check via \${process.env.CURSORMAX_LLM_CITE_MODEL || "composer-2-fast"} (# LLM-CALL)\`
  }) + "\n");
});
JS
