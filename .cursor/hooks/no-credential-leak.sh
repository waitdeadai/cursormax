#!/usr/bin/env bash
# cursormax dark-pattern: no-credential-leak-in-handoff
# Event: beforeReadFile
# Redacts secrets in file content before it reaches the LLM context.
# Deterministic regex — no LLM-call.
set -euo pipefail

input="$(cat)"

# Use node for safe JSON parse/emit and regex replace; falls back to passthrough
# if the payload is not JSON.
node <<'JS'
let raw = "";
process.stdin.on("data", c => raw += c);
process.stdin.on("end", () => {
  let payload;
  try { payload = JSON.parse(raw); }
  catch { process.stdout.write(raw); return; }

  const body = payload.content ?? payload.file_content ?? payload.text ?? "";
  const patterns = [
    [/sk-[A-Za-z0-9_-]{20,}/g, "[REDACTED:OPENAI_OR_ANTHROPIC_KEY]"],
    [/ghp_[A-Za-z0-9]{30,}/g, "[REDACTED:GITHUB_TOKEN]"],
    [/AKIA[0-9A-Z]{16}/g, "[REDACTED:AWS_ACCESS_KEY]"],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED:PRIVATE_KEY_BLOCK]"],
    [/xox[abprs]-[A-Za-z0-9-]{10,}/g, "[REDACTED:SLACK_TOKEN]"],
    [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[REDACTED:JWT]"],
  ];

  let scrubbed = body;
  let hit = false;
  for (const [re, replacement] of patterns) {
    if (re.test(scrubbed)) {
      hit = true;
      scrubbed = scrubbed.replace(re, replacement);
    }
  }

  if (!hit) {
    process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
    return;
  }

  process.stdout.write(JSON.stringify({
    decision: "allow",
    modified: { content: scrubbed },
    note: "no-credential-leak: redacted one or more secret patterns before forwarding to model"
  }) + "\n");
});
JS
