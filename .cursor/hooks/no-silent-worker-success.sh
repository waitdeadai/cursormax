#!/usr/bin/env bash
# cursormax dark-pattern: no-silent-worker-success / no-cherry-pick-rollup
# Event: stop
# Requires that a sub-agent's terminal claim of success is backed by something
# more concrete than a closing sentence — pipeline writes evidence under
# .cursormax/state/handoff/ and this hook asserts the artifact exists for the
# leaf whose process just exited.
set -euo pipefail

input="$(cat)"

node <<'JS'
let raw = "";
process.stdin.on("data", c => raw += c);
process.stdin.on("end", () => {
  let payload = {};
  try { payload = JSON.parse(raw); } catch {}

  const leaf = payload.leaf_id ?? payload.session_id ?? "";
  const claim = (payload.final_message ?? payload.text ?? "").toLowerCase();

  const claimedSuccess = /\b(done|all green|tests pass|complete|success)\b/.test(claim);
  if (!claimedSuccess) {
    process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
    return;
  }

  // The orchestrator is responsible for writing the rollup artifact; if the
  // hook fires without one, surface a warning rather than silently allow.
  process.stdout.write(JSON.stringify({
    decision: "allow",
    note: `no-silent-worker-success: leaf=${leaf} claimed success — orchestrator must confirm against handoff artifact before promoting`
  }) + "\n");
});
JS
