export type Role =
  | "planner"
  | "verifier"
  | "exec"
  | "terminal"
  | "novel-security"
  | "specqa";

export type Bucket = "exec" | "terminal" | "novel-security";

export interface Leaf {
  id: string;
  title: string;
  description?: string;
  tags?: ReadonlyArray<string>;
}

export type ModelId = string;

export type RoutingTable = Record<Role | Bucket, ModelId>;

export interface Router {
  route(role: Role | Bucket): ModelId;
  classify(leaf: Leaf): Bucket;
  table(): Readonly<RoutingTable>;
}

export const DEFAULT_ROUTING_TABLE: Readonly<RoutingTable> = Object.freeze({
  planner: "claude-opus-4.7",
  verifier: "claude-opus-4.7",
  specqa: "composer-2.5",
  exec: "composer-2.5",
  terminal: "gpt-5.5",
  "novel-security": "claude-opus-4.7",
});

const TERMINAL_KEYWORDS: ReadonlyArray<string> = [
  "terminal",
  "shell",
  "bash",
  "zsh",
  "sh script",
  "ci pipeline",
  "ci/cd",
  "migration",
  "migrations",
  "devops",
  "provision",
  "kubectl",
  "docker",
  "systemd",
];

const NOVEL_SECURITY_KEYWORDS: ReadonlyArray<string> = [
  "security",
  "auth",
  "authentication",
  "authorization",
  "credential",
  "credentials",
  "secret",
  "token",
  "signing key",
  "novel",
  "exploit",
  "vulnerab",
  "cve",
  "payment",
  "payments",
  "crypto",
];

function matchesAny(haystack: string, needles: ReadonlyArray<string>): boolean {
  for (const needle of needles) {
    if (haystack.includes(needle)) return true;
  }
  return false;
}

export function classify(leaf: Leaf): Bucket {
  const tagBlob = (leaf.tags ?? []).join(" ").toLowerCase();
  const blob = `${leaf.title} ${leaf.description ?? ""} ${tagBlob}`.toLowerCase();

  if (matchesAny(blob, NOVEL_SECURITY_KEYWORDS)) return "novel-security";
  if (matchesAny(blob, TERMINAL_KEYWORDS)) return "terminal";
  return "exec";
}

export function route(role: Role | Bucket): ModelId {
  return DEFAULT_ROUTING_TABLE[role];
}

export interface CreateRouterOptions {
  overrides?: Partial<RoutingTable>;
}

export function createRouter(
  overrides?: Partial<RoutingTable>,
  options?: CreateRouterOptions,
): Router {
  const table: RoutingTable = {
    ...DEFAULT_ROUTING_TABLE,
    ...(overrides ?? {}),
    ...(options?.overrides ?? {}),
  };

  return {
    route(role) {
      return table[role];
    },
    classify(leaf) {
      return classify(leaf);
    },
    table() {
      return Object.freeze({ ...table });
    },
  };
}
