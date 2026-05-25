#!/usr/bin/env node
import { runCli } from '../cli.js';

runCli(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`cmx: ${msg}\n`);
    process.exit(1);
  });

// SPEC requires this to be the only default export in the workspace — the binary entry.
export default runCli;
