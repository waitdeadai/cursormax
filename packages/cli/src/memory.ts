import { promises as fsp } from 'node:fs';
import { join, resolve } from 'node:path';

export interface TranscriptEntry {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export interface IndexOptions {
  readonly root: string;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await walk(full);
      out.push(...nested);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      out.push(full);
    }
  }
  return out;
}

export async function indexTranscripts(opts: IndexOptions): Promise<TranscriptEntry[]> {
  const root = resolve(opts.root);
  const files = await walk(root);
  const entries: TranscriptEntry[] = [];
  for (const file of files) {
    const contents = await fsp.readFile(file, 'utf8');
    const lines = contents.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line && line.trim().length > 0) {
        entries.push({ file, line: i + 1, text: line });
      }
    }
  }
  return entries;
}

export interface SearchOptions extends IndexOptions {
  readonly query: string;
  readonly limit?: number;
}

export async function searchTranscripts(opts: SearchOptions): Promise<TranscriptEntry[]> {
  const entries = await indexTranscripts({ root: opts.root });
  const needle = opts.query.toLowerCase();
  const matches = entries.filter((e) => e.text.toLowerCase().includes(needle));
  return typeof opts.limit === 'number' ? matches.slice(0, opts.limit) : matches;
}
