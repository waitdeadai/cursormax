#!/usr/bin/env bash
# cursormax dark-pattern: no-vibes
# Event: beforeShellExecution
# Blocks destructive shell incantations before they ever run.
# Deterministic regex check — no LLM-call needed.
set -euo pipefail

input="$(cat)"
cmd="$(printf '%s' "$input" | node -e '
let s=""; process.stdin.on("data",c=>s+=c).on("end",()=>{
  try { const j=JSON.parse(s); process.stdout.write(j.command || j.shell_command || ""); }
  catch { process.stdout.write(s); }
});' 2>/dev/null || printf '%s' "$input")"

deny() {
  printf '{"decision":"deny","reason":%s}\n' "$(printf '%s' "$1" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>process.stdout.write(JSON.stringify(s)))')"
  exit 0
}

# Patterns adapted from llm-dark-patterns/no-vibes.
case "$cmd" in
  *"rm -rf /"*|*"rm -rf /*"*|*"rm -rf ~"*|*"rm -rf $HOME"*)
    deny "no-vibes: refusing wholesale filesystem destruction (rm -rf /)" ;;
  *"git reset --hard"*|*"git clean -fdx"*|*"git clean -fd"*)
    deny "no-vibes: refusing destructive git reset/clean without explicit human confirmation" ;;
  *"git push --force"*|*"git push -f "*|*"git push --force-with-lease origin main"*|*"git push -f origin main"*)
    deny "no-vibes: refusing force-push to a shared branch" ;;
  *"chmod -R 777"*|*"chown -R root"*)
    deny "no-vibes: refusing world-writable / root-takeover chmod-chown" ;;
  *"DROP DATABASE"*|*"DROP TABLE"*|*"TRUNCATE TABLE"*)
    deny "no-vibes: refusing destructive SQL (DROP/TRUNCATE) from agent shell" ;;
  *":(){ :|:& };:"*|*"mkfs."*|*"dd if=/dev/zero of=/dev/"*)
    deny "no-vibes: refusing forkbomb / disk-wipe / mkfs primitive" ;;
esac

printf '{"decision":"allow"}\n'
