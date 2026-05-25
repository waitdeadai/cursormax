import type { StreamEvent } from './agent-runner.js';

export type ParsedEvent = StreamEvent | { readonly type: 'unknown'; readonly raw: unknown };

export function parseStreamLine(line: string): ParsedEvent | null {
  const trimmed = line.trim();
  if (trimmed.length === 0) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return { type: 'unknown', raw: trimmed };
  }
  if (!raw || typeof raw !== 'object') {
    return { type: 'unknown', raw };
  }
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type : '';
  switch (type) {
    case 'system':
      return {
        type: 'system',
        subtype: typeof obj.subtype === 'string' ? obj.subtype : 'unknown',
        ...(typeof obj.text === 'string' ? { text: obj.text } : {}),
      };
    case 'thinking':
      return { type: 'thinking', text: typeof obj.text === 'string' ? obj.text : '' };
    case 'assistant':
      return { type: 'assistant', text: typeof obj.text === 'string' ? obj.text : '' };
    case 'user':
      return { type: 'user', text: typeof obj.text === 'string' ? obj.text : '' };
    case 'tool_use':
      return {
        type: 'tool_use',
        name: typeof obj.name === 'string' ? obj.name : 'unknown',
        input: obj.input,
      };
    case 'result':
      return { type: 'result', text: typeof obj.text === 'string' ? obj.text : '' };
    default:
      return { type: 'unknown', raw };
  }
}

export async function* parseStreamChunks(
  chunks: AsyncIterable<string | Buffer>,
): AsyncGenerator<ParsedEvent> {
  let buffer = '';
  for await (const chunk of chunks) {
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      const parsed = parseStreamLine(line);
      if (parsed) yield parsed;
      newlineIdx = buffer.indexOf('\n');
    }
  }
  if (buffer.length > 0) {
    const parsed = parseStreamLine(buffer);
    if (parsed) yield parsed;
  }
}
