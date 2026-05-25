#!/usr/bin/env node
import { chmodSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const bin = resolve(here, '..', 'dist', 'bin', 'cmx.js');
if (existsSync(bin)) {
  chmodSync(bin, 0o755);
  process.stdout.write(`chmod +x ${bin}\n`);
} else {
  process.stderr.write(`postbuild: missing ${bin}\n`);
  process.exit(1);
}
