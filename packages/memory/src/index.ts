import { readFile } from 'node:fs/promises';

export type TranscriptRole =
  | 'system'
  | 'user'
  | 'assistant'
  | 'thinking'
  | 'tool_use'
  | 'result';

export interface TranscriptEntry {
  sessionId: string;
  leafId: string | undefined;
  modelId: string | undefined;
  role: TranscriptRole;
  content: string;
  raw: Record<string, unknown>;
  source: string;
  line: number;
}

export class MemoryIndex {
  readonly entries: ReadonlyArray<TranscriptEntry>;
  private readonly bySessionMap: Map<string, TranscriptEntry[]>;
  private readonly byLeafMap: Map<string, TranscriptEntry[]>;
  private readonly byModelMap: Map<string, TranscriptEntry[]>;

  constructor(entries: TranscriptEntry[]) {
    this.entries = entries;
    this.bySessionMap = new Map();
    this.byLeafMap = new Map();
    this.byModelMap = new Map();
    for (const entry of entries) {
      pushTo(this.bySessionMap, entry.sessionId, entry);
      if (entry.leafId !== undefined) pushTo(this.byLeafMap, entry.leafId, entry);
      if (entry.modelId !== undefined) pushTo(this.byModelMap, entry.modelId, entry);
    }
  }

  searchText(substr: string): TranscriptEntry[] {
    if (substr.length === 0) return [];
    const needle = substr.toLowerCase();
    const hits: TranscriptEntry[] = [];
    for (const entry of this.entries) {
      if (entry.role !== 'assistant') continue;
      if (entry.content.toLowerCase().includes(needle)) hits.push(entry);
    }
    return hits;
  }

  bySession(sessionId: string): TranscriptEntry[] {
    return [...(this.bySessionMap.get(sessionId) ?? [])];
  }

  byLeaf(leafId: string): TranscriptEntry[] {
    return [...(this.byLeafMap.get(leafId) ?? [])];
  }

  byModel(modelId: string): TranscriptEntry[] {
    return [...(this.byModelMap.get(modelId) ?? [])];
  }
}

interface RawEvent {
  type?: unknown;
  subtype?: unknown;
  session_id?: unknown;
  sessionId?: unknown;
  leaf_id?: unknown;
  leafId?: unknown;
  model?: unknown;
  model_id?: unknown;
  modelId?: unknown;
  content?: unknown;
  text?: unknown;
  message?: unknown;
  input?: unknown;
  name?: unknown;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function normalizeRole(type: unknown): TranscriptRole | undefined {
  if (typeof type !== 'string') return undefined;
  switch (type) {
    case 'system':
    case 'user':
    case 'assistant':
    case 'thinking':
    case 'tool_use':
    case 'result':
      return type;
    default:
      return undefined;
  }
}

function extractContent(raw: RawEvent): string {
  const direct = asString(raw.content) ?? asString(raw.text) ?? asString(raw.message);
  if (direct !== undefined) return direct;
  if (raw.input !== undefined) {
    try {
      return JSON.stringify(raw.input);
    } catch {
      return '';
    }
  }
  return '';
}

function parseLine(
  line: string,
  source: string,
  lineNumber: number,
): TranscriptEntry | undefined {
  const trimmed = line.trim();
  if (trimmed.length === 0) return undefined;

  let raw: RawEvent;
  try {
    raw = JSON.parse(trimmed) as RawEvent;
  } catch {
    return undefined;
  }

  const role = normalizeRole(raw.type);
  if (role === undefined) return undefined;

  const sessionId = asString(raw.session_id) ?? asString(raw.sessionId);
  if (sessionId === undefined) return undefined;

  const leafId = asString(raw.leaf_id) ?? asString(raw.leafId);
  const modelId =
    asString(raw.model) ?? asString(raw.model_id) ?? asString(raw.modelId);

  return {
    sessionId,
    leafId,
    modelId,
    role,
    content: extractContent(raw),
    raw: raw as Record<string, unknown>,
    source,
    line: lineNumber,
  };
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, [value]);
  } else {
    existing.push(value);
  }
}

export async function indexTranscripts(paths: string[]): Promise<MemoryIndex> {
  const entries: TranscriptEntry[] = [];
  let sessionContext: { sessionId?: string; leafId?: string; modelId?: string } = {};

  for (const path of paths) {
    const text = await readFile(path, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === undefined) continue;
      const entry = parseLine(line, path, i + 1);
      if (entry === undefined) continue;

      if (entry.role === 'system') {
        sessionContext = {
          sessionId: entry.sessionId,
          leafId: entry.leafId,
          modelId: entry.modelId,
        };
      } else if (entry.sessionId === sessionContext.sessionId) {
        if (entry.leafId === undefined && sessionContext.leafId !== undefined) {
          entry.leafId = sessionContext.leafId;
        }
        if (entry.modelId === undefined && sessionContext.modelId !== undefined) {
          entry.modelId = sessionContext.modelId;
        }
      }

      entries.push(entry);
    }
  }

  return new MemoryIndex(entries);
}
