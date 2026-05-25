#!/usr/bin/env bash
# cursormax dark-pattern: MCP gating
# Event: beforeMCPExecution
# Allowlist for MCP servers/tools. Deny anything not declared.
set -euo pipefail

input="$(cat)"

node <<'JS'
let raw = "";
process.stdin.on("data", c => raw += c);
process.stdin.on("end", () => {
  let payload;
  try { payload = JSON.parse(raw); }
  catch { process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n"); return; }

  const server = payload.server ?? payload.mcp_server ?? "";
  const tool = payload.tool ?? payload.tool_name ?? "";

  const allow = new Set([
    "cursormax",
    "filesystem",
    "git",
  ]);

  if (!server || allow.has(server)) {
    process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
    return;
  }

  process.stdout.write(JSON.stringify({
    decision: "deny",
    reason: `mcp-gate: MCP server "${server}" (tool "${tool}") is not on the cursormax allowlist`
  }) + "\n");
});
JS
