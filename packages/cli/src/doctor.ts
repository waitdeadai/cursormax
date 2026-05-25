import { spawnSync } from 'node:child_process';

export type Status = 'ok' | 'unavailable';

export interface DoctorSection {
  readonly name: 'auth' | 'usage' | 'agent-binary';
  readonly status: Status;
  readonly detail: string;
}

export interface DoctorReport {
  readonly exitCode: 0;
  readonly sections: ReadonlyArray<DoctorSection>;
}

export interface DoctorOptions {
  readonly envOverride?: Record<string, string | undefined>;
}

function checkAuth(env: NodeJS.ProcessEnv): DoctorSection {
  const cursorKey = env.CURSOR_API_KEY;
  const anthropicKey = env.ANTHROPIC_API_KEY;
  if (cursorKey || anthropicKey) {
    const which = [cursorKey ? 'CURSOR_API_KEY' : null, anthropicKey ? 'ANTHROPIC_API_KEY' : null]
      .filter((v): v is string => v !== null)
      .join('+');
    return { name: 'auth', status: 'ok', detail: `keys present (${which})` };
  }
  return {
    name: 'auth',
    status: 'unavailable',
    detail: 'no CURSOR_API_KEY or ANTHROPIC_API_KEY; doctor cannot verify auth offline',
  };
}

function checkUsage(env: NodeJS.ProcessEnv): DoctorSection {
  if (!env.CURSOR_API_KEY) {
    return {
      name: 'usage',
      status: 'unavailable',
      detail: 'usage dashboard requires CURSOR_API_KEY; skipped offline',
    };
  }
  return {
    name: 'usage',
    status: 'unavailable',
    detail: 'usage dashboard read not implemented in offline mode',
  };
}

function checkAgentBinary(env: NodeJS.ProcessEnv): DoctorSection {
  const candidates = ['cursor-agent', 'agent'];
  for (const candidate of candidates) {
    try {
      const res = spawnSync(candidate, ['--version'], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 1500,
      });
      if (res.status === 0) {
        const detail = (res.stdout?.toString() ?? '').trim() || 'reported version 0';
        return { name: 'agent-binary', status: 'ok', detail: `${candidate}: ${detail}` };
      }
    } catch {
      /* try next */
    }
  }
  return {
    name: 'agent-binary',
    status: 'unavailable',
    detail: 'cursor-agent not on PATH; fake runner can still drive the pipeline offline',
  };
}

export async function runDoctor(opts: DoctorOptions = {}): Promise<DoctorReport> {
  const env: NodeJS.ProcessEnv = { ...process.env, ...(opts.envOverride ?? {}) };
  // strip explicitly undefined overrides from the merged env so checks can rely on absence
  for (const [k, v] of Object.entries(opts.envOverride ?? {})) {
    if (v === undefined) delete env[k];
  }
  const sections: DoctorSection[] = [checkAuth(env), checkUsage(env), checkAgentBinary(env)];
  return { exitCode: 0, sections };
}

export function formatDoctor(report: DoctorReport): string {
  const lines: string[] = ['cmx doctor'];
  for (const section of report.sections) {
    lines.push(`  ${section.name}: ${section.status} — ${section.detail}`);
  }
  return lines.join('\n');
}
