import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
process.chdir(repoRoot);
const cursorDir = join(repoRoot, '.cursor');

function rel(p) {
  return join(cursorDir, p);
}

test('hooks-json: .cursor/hooks.json parses and registers required events', () => {
  const raw = readFileSync(rel('hooks.json'), 'utf8');
  const cfg = JSON.parse(raw);
  const root = cfg.hooks ?? cfg;
  const required = [
    'beforeShellExecution',
    'beforeReadFile',
    'afterFileEdit',
    'beforeMCPExecution',
    'stop',
    'afterAgentResponse',
  ];
  for (const ev of required) {
    assert.ok(root[ev], `hooks.json missing event entry for ${ev}`);
  }
});

test('hooks-scripts: required hook executables exist, are +x, and pass bash -n', () => {
  const required = ['no-vibes.sh', 'no-credential-leak.sh', 'no-approval-sneak.sh'];
  for (const f of required) {
    const p = rel(`hooks/${f}`);
    assert.ok(existsSync(p), `missing hook script: ${p}`);
    const mode = statSync(p).mode;
    assert.ok(
      (mode & 0o111) !== 0,
      `hook script not executable: ${p} (mode=${(mode & 0o777).toString(8)})`,
    );
  }
  execSync('bash -n .cursor/hooks/no-vibes.sh .cursor/hooks/no-credential-leak.sh .cursor/hooks/no-approval-sneak.sh', {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
});

test('hooks-llm-markers: at least one hook script is marked `# LLM-CALL`', () => {
  const out = execSync('grep -lE "^# LLM-CALL" .cursor/hooks/*.sh', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.ok(out.trim().length > 0, 'no hook script contains a `# LLM-CALL` marker');
});

test('agents-md: planner, executor, verifier carry the correct model per role', () => {
  const expectations = {
    'planner.md': 'claude-opus-4.7',
    'executor.md': 'composer-2.5',
    'verifier.md': 'claude-opus-4.7',
  };
  for (const [file, expected] of Object.entries(expectations)) {
    const p = rel(`agents/${file}`);
    assert.ok(existsSync(p), `missing agent declaration: ${p}`);
    const body = readFileSync(p, 'utf8');
    assert.match(body, /^---\s*$/m, `${file} missing YAML frontmatter fence`);
    const re = new RegExp(`^model:\\s*${expected.replace(/\./g, '\\.')}\\s*$`, 'm');
    assert.match(body, re, `${file} expected \`model: ${expected}\` in frontmatter`);
  }
});

test('commands-md: cmax, opusolo, workflow slash-command files exist and are non-empty', () => {
  for (const f of ['cmax.md', 'opusolo.md', 'workflow.md']) {
    const p = rel(`commands/${f}`);
    assert.ok(existsSync(p), `missing command file: ${p}`);
    const body = readFileSync(p, 'utf8').trim();
    assert.ok(body.length > 0, `${p} is empty`);
  }
});
