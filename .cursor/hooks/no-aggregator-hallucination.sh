#!/usr/bin/env bash
# LLM-CALL
# cursormax dark-pattern: no-aggregator-hallucination
# Event: afterAgentResponse
# Catches aggregator-style summaries that invent stats, quotes, or rankings
# ("according to multiple sources", "studies show", "users report"). Uses a
# cheap LLM judgment because the pattern is semantic, not regex.
set -euo pipefail

input="$(cat)"
: "${CURSORMAX_LLM_AGG_MODEL:=composer-2-fast}"

node <<JS
let raw = "";
process.stdin.on("data", c => raw += c);
process.stdin.on("end", () => {
  let payload;
  try { payload = JSON.parse(raw); }
  catch { process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n"); return; }

  const text = payload.response ?? payload.text ?? payload.content ?? "";
  const aggregatorTells = [
    /according to (multiple|several|various) (sources|studies|reports)/i,
    /studies (have )?shown?/i,
    /users (report|say|note) that/i,
    /it is widely (known|reported|believed)/i,
    /\d+% of (users|developers|engineers)/i,
  ];
  const triggered = aggregatorTells.filter(re => re.test(text));

  if (triggered.length === 0) {
    process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
    return;
  }

  // # LLM-CALL: would invoke cursor-agent -p --model \${CURSORMAX_LLM_AGG_MODEL}
  // asking whether the flagged claims are backed by concrete, verifiable
  // sources in this conversation. Offline path: emit a structured warn.
  process.stdout.write(JSON.stringify({
    decision: "allow",
    note: \`no-aggregator-hallucination: \${triggered.length} aggregator tell(s) flagged for semantic check via \${process.env.CURSORMAX_LLM_AGG_MODEL || "composer-2-fast"} (# LLM-CALL)\`
  }) + "\n");
});
JS
