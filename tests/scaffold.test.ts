import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const r = (p: string) => join(repoRoot, p);

const readJson = (p: string): unknown =>
  JSON.parse(readFileSync(r(p), 'utf8'));

const readText = (p: string): string => readFileSync(r(p), 'utf8');

const walkFiles = function* (dir: string): Generator<string> {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walkFiles(full);
    else yield full;
  }
};

describe('scaffold-files: required files exist', () => {
  it.each([
    'pnpm-workspace.yaml',
    'package.json',
    'tsconfig.base.json',
    'AGENTS.md',
    '.cursor/rules/cursormax.mdc',
  ])('exists: %s', (p) => {
    expect(existsSync(r(p)), `expected ${p} to exist at repo root`).toBe(true);
  });
});

describe('scaffold-files: pnpm-workspace.yaml declares packages/*', () => {
  it('contains a packages/* entry', () => {
    const content = readText('pnpm-workspace.yaml');
    expect(content).toMatch(/(^|\s)['"]?packages\/\*['"]?(\s|$)/m);
  });
});

describe('scaffold-files: tsconfig.base.json is strict + ESM + NodeNext', () => {
  const cfg = readJson('tsconfig.base.json') as {
    compilerOptions?: Record<string, unknown>;
  };
  const co = cfg.compilerOptions ?? {};

  it('strict: true', () => {
    expect(co.strict).toBe(true);
  });
  it('module: NodeNext', () => {
    expect(co.module).toBe('NodeNext');
  });
  it('moduleResolution: NodeNext', () => {
    expect(co.moduleResolution).toBe('NodeNext');
  });
});

describe('scaffold-files: root package.json wires workspace scripts', () => {
  const pkg = readJson('package.json') as {
    scripts?: Record<string, string>;
    type?: string;
  };
  it('is type: module (ESM)', () => {
    expect(pkg.type).toBe('module');
  });
  it.each(['typecheck', 'test', 'build'])('exposes script: %s', (s) => {
    expect(pkg.scripts?.[s], `missing root script ${s}`).toBeTruthy();
  });
});

describe('scaffold-files: .cursor/rules/cursormax.mdc is non-empty', () => {
  it('has body content', () => {
    if (!existsSync(r('.cursor/rules/cursormax.mdc'))) {
      throw new Error('.cursor/rules/cursormax.mdc does not exist');
    }
    const txt = readText('.cursor/rules/cursormax.mdc');
    expect(txt.trim().length).toBeGreaterThan(20);
  });
});

describe('scaffold-files: AGENTS.md is non-empty', () => {
  it('has body content', () => {
    if (!existsSync(r('AGENTS.md'))) {
      throw new Error('AGENTS.md does not exist');
    }
    const txt = readText('AGENTS.md');
    expect(txt.trim().length).toBeGreaterThan(20);
  });
});

describe('scaffold-no-default-exports: no `export default` in packages/', () => {
  it('zero default-export lines under packages/', () => {
    const offenders: string[] = [];
    const pkgsDir = r('packages');
    for (const file of walkFiles(pkgsDir)) {
      if (!/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(file)) continue;
      const rel = relative(repoRoot, file).split(sep).join('/');
      // Allowed exception: the cli binary entry — does not exist yet in this sub-Spec.
      if (rel === 'packages/cli/src/bin/cmx.ts') continue;
      const txt = readFileSync(file, 'utf8');
      if (/^export default\b/m.test(txt)) {
        offenders.push(rel);
      }
    }
    expect(offenders, `default exports found in: ${offenders.join(', ')}`).toEqual([]);
  });
});
