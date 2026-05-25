import { describe, test, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { indexTranscripts, type MemoryIndex } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, 'fixtures/sample.jsonl');

describe('@cursormax/memory', () => {
  test('indexTranscripts indexes a sample transcript and search returns hits', async () => {
    const index: MemoryIndex = await indexTranscripts([fixture]);

    const textHits = index.searchText('implement the spec');
    expect(textHits.length).toBeGreaterThan(0);
    expect(textHits[0]?.sessionId).toBe('sess-cursormax-001');

    const sessionHits = index.bySession('sess-cursormax-001');
    expect(sessionHits.length).toBeGreaterThan(0);
    expect(sessionHits.every((e) => e.sessionId === 'sess-cursormax-001')).toBe(true);

    const leafHits = index.byLeaf('leaf-decompose');
    expect(leafHits.length).toBeGreaterThan(0);

    const modelHits = index.byModel('claude-opus-4.7');
    expect(modelHits.length).toBeGreaterThan(0);
    expect(modelHits.every((e) => e.modelId === 'claude-opus-4.7')).toBe(true);
  });
});
