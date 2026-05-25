export interface SystemInitEvent {
  type: "system_init";
  model: string;
  cwd: string;
  sessionId: string;
}

export interface UserEvent {
  type: "user";
  text: string;
}

export interface ThinkingEvent {
  type: "thinking";
  text: string;
}

export interface AssistantEvent {
  type: "assistant";
  text: string;
}

export interface ToolUseEvent {
  type: "tool_use";
  name: string;
  input: unknown;
  id?: string;
}

export interface ResultEvent {
  type: "result";
  subtype?: string;
  text?: string;
  durationMs?: number;
  isError?: boolean;
}

export interface ParseErrorEvent {
  type: "parse_error";
  raw: string;
  error: string;
}

export interface GateAbortEvent {
  type: "gate_abort";
  reason: string;
  matched: string;
  toolUseId?: string;
}

export type StreamEvent =
  | SystemInitEvent
  | UserEvent
  | ThinkingEvent
  | AssistantEvent
  | ToolUseEvent
  | ResultEvent
  | ParseErrorEvent
  | GateAbortEvent;

export const StreamEvent = {
  isSystemInit: (e: StreamEvent): e is SystemInitEvent =>
    e.type === "system_init",
  isUser: (e: StreamEvent): e is UserEvent => e.type === "user",
  isThinking: (e: StreamEvent): e is ThinkingEvent => e.type === "thinking",
  isAssistant: (e: StreamEvent): e is AssistantEvent => e.type === "assistant",
  isToolUse: (e: StreamEvent): e is ToolUseEvent => e.type === "tool_use",
  isResult: (e: StreamEvent): e is ResultEvent => e.type === "result",
  isParseError: (e: StreamEvent): e is ParseErrorEvent =>
    e.type === "parse_error",
  isGateAbort: (e: StreamEvent): e is GateAbortEvent => e.type === "gate_abort",
} as const;

type Chunk = string | Uint8Array;
type StreamInput = AsyncIterable<Chunk> | Iterable<Chunk>;

async function* toAsyncIterable<T>(
  input: AsyncIterable<T> | Iterable<T>,
): AsyncIterable<T> {
  if (Symbol.asyncIterator in input) {
    yield* input as AsyncIterable<T>;
  } else {
    for (const item of input as Iterable<T>) yield item;
  }
}

function decode(chunk: Chunk): string {
  if (typeof chunk === "string") return chunk;
  return new TextDecoder("utf-8").decode(chunk);
}

function mapRecord(raw: unknown, line: string): StreamEvent {
  if (typeof raw !== "object" || raw === null) {
    return {
      type: "parse_error",
      raw: line,
      error: "ndjson line did not decode to an object",
    };
  }
  const r = raw as Record<string, unknown>;
  const t = r["type"];
  const subtype = typeof r["subtype"] === "string" ? (r["subtype"] as string) : undefined;

  if (t === "system" && subtype === "init") {
    return {
      type: "system_init",
      model: String(r["model"] ?? ""),
      cwd: String(r["cwd"] ?? ""),
      sessionId: String(r["session_id"] ?? r["sessionId"] ?? ""),
    };
  }
  if (t === "user") {
    return { type: "user", text: String(r["text"] ?? "") };
  }
  if (t === "thinking") {
    return { type: "thinking", text: String(r["text"] ?? "") };
  }
  if (t === "assistant") {
    return { type: "assistant", text: String(r["text"] ?? "") };
  }
  if (t === "tool_use") {
    const ev: ToolUseEvent = {
      type: "tool_use",
      name: String(r["name"] ?? ""),
      input: r["input"],
    };
    if (typeof r["id"] === "string") ev.id = r["id"] as string;
    return ev;
  }
  if (t === "result") {
    const ev: ResultEvent = { type: "result" };
    if (typeof r["subtype"] === "string") ev.subtype = r["subtype"] as string;
    if (typeof r["text"] === "string") ev.text = r["text"] as string;
    const dur = r["duration_ms"] ?? r["durationMs"];
    if (typeof dur === "number") ev.durationMs = dur;
    const err = r["is_error"] ?? r["isError"];
    if (typeof err === "boolean") ev.isError = err;
    return ev;
  }

  return {
    type: "parse_error",
    raw: line,
    error: `unknown event type: ${String(t)}`,
  };
}

export async function* parseStream(
  input: StreamInput,
): AsyncGenerator<StreamEvent> {
  let buffer = "";
  for await (const chunk of toAsyncIterable(input)) {
    buffer += decode(chunk);
    let idx: number;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line === "") continue;
      yield parseLine(line);
    }
  }
  const tail = buffer.trim();
  if (tail !== "") yield parseLine(tail);
}

function parseLine(line: string): StreamEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch (err) {
    return {
      type: "parse_error",
      raw: line,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  return mapRecord(raw, line);
}

export interface GateOptions {
  denyToolNames?: ReadonlyArray<string | RegExp>;
}

function matchesDeny(
  name: string,
  matchers: ReadonlyArray<string | RegExp>,
): string | null {
  for (const m of matchers) {
    if (typeof m === "string") {
      if (m === name) return m;
    } else if (m.test(name)) {
      return m.source;
    }
  }
  return null;
}

export async function* gate(
  events: AsyncIterable<StreamEvent> | Iterable<StreamEvent>,
  opts: GateOptions = {},
): AsyncGenerator<StreamEvent> {
  const deny = opts.denyToolNames ?? [];
  for await (const ev of toAsyncIterable(events)) {
    if (ev.type === "tool_use") {
      const matched = matchesDeny(ev.name, deny);
      if (matched !== null) {
        yield ev;
        const abort: GateAbortEvent = {
          type: "gate_abort",
          matched: ev.name,
          reason: `denied tool_use: ${ev.name} matched policy ${matched}`,
        };
        if (typeof ev.id === "string") abort.toolUseId = ev.id;
        yield abort;
        return;
      }
    }
    yield ev;
  }
}
