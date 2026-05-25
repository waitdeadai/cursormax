export type Role = 'planner' | 'verifier' | 'specqa' | 'exec' | 'terminal' | 'novel-security';

export type ModelId =
  | 'claude-opus-4.7'
  | 'composer-2.5'
  | 'composer-2.5-fast'
  | 'gpt-5.5'
  | 'auto';

const TABLE: Readonly<Record<Role, ModelId>> = Object.freeze({
  planner: 'claude-opus-4.7',
  verifier: 'claude-opus-4.7',
  specqa: 'composer-2.5',
  exec: 'composer-2.5',
  terminal: 'gpt-5.5',
  'novel-security': 'claude-opus-4.7',
});

export interface RouteOptions {
  readonly leaf: string;
  readonly role: Role;
}

export function routeLeaf(opts: RouteOptions): ModelId {
  const model = TABLE[opts.role];
  if (!model) {
    throw new Error(`unknown role: ${opts.role} (leaf=${opts.leaf})`);
  }
  return model;
}

export function routingTable(): Readonly<Record<Role, ModelId>> {
  return TABLE;
}
