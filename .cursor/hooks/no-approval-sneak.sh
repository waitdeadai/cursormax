#!/usr/bin/env bash
# cursormax dark-pattern: no-approval-sneak
# Event: afterFileEdit
# Surfaces (and blocks if needed) edits to sensitive paths so `--force` cannot
# silently land secrets or CI changes.
# Deterministic path check — no LLM-call.
set -euo pipefail

input="$(cat)"

node <<'JS'
let raw = "";
process.stdin.on("data", c => raw += c);
process.stdin.on("end", () => {
  let payload;
  try { payload = JSON.parse(raw); }
  catch { process.stdout.write(raw); return; }

  const path = payload.path ?? payload.file_path ?? payload.file ?? "";
  const sensitive = [
    /(^|\/)\.env(\..+)?$/,
    /(^|\/)secrets\//,
    /(^|\/)\.ssh\//,
    /(^|\/)\.aws\//,
    /(^|\/)\.gnupg\//,
    /(^|\/)credentials(\.json|\.yaml|\.yml)?$/,
    /(^|\/)id_(rsa|ed25519|ecdsa)(\.pub)?$/,
    /(^|\/)\.github\/workflows\//,
    /(^|\/)deploy\/.*production/i,
  ];

  const hit = sensitive.find(re => re.test(path));
  if (!hit) {
    process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
    return;
  }

  process.stdout.write(JSON.stringify({
    decision: "deny",
    reason: `no-approval-sneak: edit to sensitive path ${path} requires fresh human approval; cannot land under --force`
  }) + "\n");
});
JS
