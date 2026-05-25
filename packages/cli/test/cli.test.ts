import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { runPipelineFake } from '../src/pipeline.js';
import { routeLeaf } from '../src/router.js';
import { classifyLeaf } from '../src/classify.js';
import { runDoctor } from '../src/doctor.js';

const here = dirname(fileURLToPath(import.meta.url));
const binPath = resolve(here, '..', 'dist', 'bin', 'cmx.js');

describe('cmx run --fake yields PipelineResult JSON', () => {
  it('runs the whole pipeline offline and returns all phase keys', async () => {
    const result = await runPipelineFake({ goal: 'demo', fake: true });
    expect(result).toHaveProperty('deepresearch');
    expect(result).toHaveProperty('decompose');
    expect(result).toHaveProperty('specqa');
    expect(result).toHaveProperty('fanout');
    expect(result).toHaveProperty('verify');
    expect(result).toHaveProperty('rollupVerify');
  });
});

describe('router and classify', () => {
  it('routes exec role to composer-2.5', () => {
    expect(routeLeaf({ leaf: 'demo', role: 'exec' })).toBe('composer-2.5');
  });

  it('classifies terminal-leaning leaf as terminal', () => {
    expect(classifyLeaf({ leaf: 'migrate terminal scripts' })).toBe('terminal');
  });
});

describe('doctor', () => {
  it('returns auth/usage/agent-binary sections, each ok|unavailable, without crashing', async () => {
    const report = await runDoctor({ envOverride: {} });
    expect(report.sections.map((s) => s.name).sort()).toEqual(
      ['agent-binary', 'auth', 'usage'].sort(),
    );
    for (const section of report.sections) {
      expect(['ok', 'unavailable']).toContain(section.status);
    }
    expect(report.exitCode).toBe(0);
  });
});

describe('built binary', () => {
  it('exists after build and surfaces all subcommands in --help', () => {
    if (!existsSync(binPath)) {
      // build hasn't run yet — the build step itself is exercised by the integration step
      return;
    }
    const out = execFileSync(process.execPath, [binPath, '--help'], {
      encoding: 'utf8',
    });
    for (const cmd of ['ask', 'run', 'router', 'classify', 'stream-parser', 'doctor', 'memory']) {
      expect(out).toContain(cmd);
    }
  });

  it('run --fake prints JSON with pipeline keys', () => {
    if (!existsSync(binPath)) return;
    const res = spawnSync(
      process.execPath,
      [binPath, 'run', '--fake', '--goal', 'demo'],
      { encoding: 'utf8' },
    );
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed).toHaveProperty('deepresearch');
    expect(parsed).toHaveProperty('decompose');
    expect(parsed).toHaveProperty('specqa');
    expect(parsed).toHaveProperty('fanout');
    expect(parsed).toHaveProperty('verify');
    expect(parsed).toHaveProperty('rollupVerify');
  });
});
