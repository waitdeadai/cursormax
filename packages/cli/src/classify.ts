export type Bucket = 'exec' | 'terminal' | 'novel-security';

const TERMINAL_KEYWORDS: ReadonlyArray<string> = [
  'terminal',
  'shell',
  'bash',
  'zsh',
  'sh script',
  'ci pipeline',
  'ci/cd',
  'migrate',
  'migration',
  'migrations',
  'devops',
  'provision',
  'kubectl',
  'docker',
  'systemd',
];

const NOVEL_SECURITY_KEYWORDS: ReadonlyArray<string> = [
  'security',
  'auth ',
  'authentication',
  'authorization',
  'credential',
  'credentials',
  'secret',
  'token',
  'signing key',
  'novel',
  'exploit',
  'vulnerab',
  'cve',
  'payment',
  'payments',
  'crypto',
];

function matchesAny(haystack: string, needles: ReadonlyArray<string>): boolean {
  for (const needle of needles) {
    if (haystack.includes(needle)) return true;
  }
  return false;
}

export interface ClassifyOptions {
  readonly leaf: string;
  readonly description?: string;
  readonly tags?: ReadonlyArray<string>;
}

export function classifyLeaf(opts: ClassifyOptions): Bucket {
  const tagBlob = (opts.tags ?? []).join(' ').toLowerCase();
  const blob = `${opts.leaf} ${opts.description ?? ''} ${tagBlob}`.toLowerCase();

  if (matchesAny(blob, NOVEL_SECURITY_KEYWORDS)) return 'novel-security';
  if (matchesAny(blob, TERMINAL_KEYWORDS)) return 'terminal';
  return 'exec';
}
