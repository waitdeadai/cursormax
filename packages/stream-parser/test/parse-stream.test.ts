import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  StreamEvent,
  gate,
  parseStream,
  type AssistantEvent,
  type GateAbortEvent,
  type ParseErrorEvent,
  type ResultEvent,
  type StreamEvent as StreamEventT,
  type SystemInitEvent,
  type ToolUseEvent,
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(here, "fixtures", "sample.ndjson");

async function* asAsyncIterable<T>(items: Iterable<T>): AsyncIterable<T> {
  for (const item of items) yield item;
}

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const v of it) out.push(v);
  return out;
}

describe("@cursormax/stream-parser public surface", () => {
  it("exposes parseStream, StreamEvent, and gate as runtime values", () => {
    expect(typeof parseStream).toBe("function");
    expect(typeof gate).toBe("function");
    expect(StreamEvent).toBeDefined();
    expect(typeof StreamEvent.isSystemInit).toBe("function");
    expect(typeof StreamEvent.isToolUse).toBe("function");
    expect(typeof StreamEvent.isResult).toBe("function");
    expect(typeof StreamEvent.isParseError).toBe("function");
    expect(typeof StreamEvent.isGateAbort).toBe("function");
  });
});

describe("parseStream", () => {
  it("emits typed events for system/init, assistant, tool_use, result", async () => {
    const content = await readFile(fixturePath, "utf8");
    const events = await collect(parseStream(asAsyncIterable([content])));

    const systemInit = events.find(StreamEvent.isSystemInit) as
      | SystemInitEvent
      | undefined;
    expect(systemInit).toBeDefined();
    expect(systemInit?.type).toBe("system_init");
    expect(systemInit?.model).toBe("composer-2.5");
    expect(systemInit?.cwd).toBe("/repo/example");
    expect(systemInit?.sessionId).toBe("sess-abc-123");

    const assistantEvents = events.filter(
      (e): e is AssistantEvent => e.type === "assistant",
    );
    expect(assistantEvents.length).toBeGreaterThanOrEqual(1);
    expect(assistantEvents[0]?.text).toContain("reading the existing code");

    const toolUses = events.filter(StreamEvent.isToolUse) as ToolUseEvent[];
    expect(toolUses.length).toBe(2);
    expect(toolUses[0]?.name).toBe("bash");
    expect(toolUses[0]?.id).toBe("tu_1");
    expect((toolUses[0]?.input as { command: string }).command).toBe("ls -la");
    expect(toolUses[1]?.name).toBe("edit_file");

    const result = events.find(StreamEvent.isResult) as ResultEvent | undefined;
    expect(result).toBeDefined();
    expect(result?.type).toBe("result");
    expect(result?.subtype).toBe("success");
    expect(result?.durationMs).toBe(1234);
    expect(result?.isError).toBe(false);

    const lastEvent = events[events.length - 1];
    expect(lastEvent?.type).toBe("result");
  });

  it("surfaces malformed JSON as ParseErrorEvent", async () => {
    const lines = [
      '{"type":"system","subtype":"init","model":"composer-2.5","cwd":"/repo","session_id":"sess-x"}',
      "{not valid json at all",
      '{"type":"assistant","text":"hello after error"}',
      '{"type":"result","subtype":"success","duration_ms":1,"is_error":false}',
      "",
    ].join("\n");

    const events = await collect(parseStream(asAsyncIterable([lines])));

    const parseErrors = events.filter(
      StreamEvent.isParseError,
    ) as ParseErrorEvent[];
    expect(parseErrors).toHaveLength(1);
    expect(parseErrors[0]?.type).toBe("parse_error");
    expect(parseErrors[0]?.raw).toContain("not valid json");
    expect(parseErrors[0]?.error).toBeTruthy();

    const assistant = events.find(
      (e): e is AssistantEvent => e.type === "assistant",
    );
    expect(assistant?.text).toBe("hello after error");

    const result = events.find(StreamEvent.isResult);
    expect(result).toBeDefined();
  });
});

describe("gate", () => {
  it("short-circuits when a tool_use matches a denied matcher", async () => {
    const events: StreamEventT[] = [
      {
        type: "system_init",
        model: "composer-2.5",
        cwd: "/repo",
        sessionId: "sess-y",
      },
      { type: "assistant", text: "about to run a dangerous command" },
      {
        type: "tool_use",
        name: "bash",
        id: "tu_danger",
        input: { command: "rm -rf /" },
      },
      // This result must never reach the consumer because gate aborted first.
      {
        type: "result",
        subtype: "success",
        durationMs: 1,
        isError: false,
      },
    ];

    const out = await collect(
      gate(asAsyncIterable(events), {
        denyToolNames: [/^bash$/],
      }),
    );

    const last = out[out.length - 1] as GateAbortEvent;
    expect(last).toBeDefined();
    expect(last.type).toBe("gate_abort");
    expect(StreamEvent.isGateAbort(last)).toBe(true);
    expect(last.matched).toBe("bash");
    expect(last.reason).toContain("bash");

    // No result event slipped through after the abort.
    const resultAfterAbort = out.find(StreamEvent.isResult);
    expect(resultAfterAbort).toBeUndefined();
  });
});
