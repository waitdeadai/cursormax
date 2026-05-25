import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import {
  AgentRunner,
  CursorAgentRunner,
  FakeAgentRunner,
  type SpawnedAgentProcess,
  type SpawnFactory,
  type StreamEvent,
} from "../src/index.js";

const scriptedEvents: StreamEvent[] = [
  { type: "system", subtype: "init", model: "composer-2.5", session_id: "s-1" },
  { type: "assistant", content: "hello" },
  { type: "result", subtype: "success", duration_ms: 12 },
];

function collectStdoutFromLines(lines: readonly string[]): Readable {
  const chunks = lines.map((l) => `${l}\n`);
  return Readable.from(chunks);
}

function makeFakeSpawn(opts: {
  stdoutLines: readonly string[];
  exitCode: number;
  capture: { cmd?: string; args?: readonly string[]; cwd?: string | undefined };
}): SpawnFactory {
  return (cmd, args, options) => {
    opts.capture.cmd = cmd;
    opts.capture.args = args;
    opts.capture.cwd = options?.cwd;
    const proc: SpawnedAgentProcess = {
      stdout: collectStdoutFromLines(opts.stdoutLines),
      stderr: Readable.from([]),
      exitCode: Promise.resolve(opts.exitCode),
    };
    return proc;
  };
}

describe("AgentRunner public surface", () => {
  it("exports AgentRunner, CursorAgentRunner, FakeAgentRunner", () => {
    expect(typeof AgentRunner).toBe("function");
    expect(typeof CursorAgentRunner).toBe("function");
    expect(typeof FakeAgentRunner).toBe("function");
    expect(new CursorAgentRunner()).toBeInstanceOf(AgentRunner);
    expect(new FakeAgentRunner([])).toBeInstanceOf(AgentRunner);
  });
});

describe("FakeAgentRunner", () => {
  it("FakeAgentRunner replays scripted NDJSON events", async () => {
    const runner = new FakeAgentRunner(scriptedEvents);
    const got: StreamEvent[] = [];
    for await (const ev of runner.run({
      model: "composer-2.5",
      leaf: "leaf-1",
      file: "/tmp/spec.md",
    })) {
      got.push(ev);
    }
    expect(got).toEqual(scriptedEvents);
  });

  it("FakeAgentRunner replays NDJSON string lines deterministically", async () => {
    const lines = scriptedEvents.map((e) => JSON.stringify(e));
    const runner = new FakeAgentRunner(lines);
    const got: StreamEvent[] = [];
    for await (const ev of runner.run({
      model: "composer-2.5",
      leaf: "leaf-2",
      file: "/tmp/spec.md",
    })) {
      got.push(ev);
    }
    expect(got).toEqual(scriptedEvents);
  });
});

describe("CursorAgentRunner", () => {
  it("CursorAgentRunner builds the correct argv", async () => {
    const capture: { cmd?: string; args?: readonly string[]; cwd?: string | undefined } = {};
    const stdoutLines = [
      JSON.stringify({ type: "system", subtype: "init", session_id: "abc" }),
      JSON.stringify({ type: "result", subtype: "success" }),
    ];
    const spawn = makeFakeSpawn({ stdoutLines, exitCode: 0, capture });
    const runner = new CursorAgentRunner({ spawn });
    const collected: StreamEvent[] = [];
    for await (const ev of runner.run({
      model: "composer-2.5",
      leaf: "leaf-argv",
      file: "/tmp/specs/leaf-argv.md",
      cwd: "/tmp/wt-leaf-argv",
    })) {
      collected.push(ev);
    }
    expect(capture.cmd).toBe("cursor-agent");
    const args = capture.args ?? [];
    expect(args).toContain("-p");
    expect(args).toContain("--force");
    expect(args).toContain("--output-format");
    expect(args).toContain("stream-json");
    const modelIdx = args.indexOf("--model");
    expect(modelIdx).toBeGreaterThanOrEqual(0);
    expect(args[modelIdx + 1]).toBe("composer-2.5");
    const fileIdx = args.indexOf("--file");
    expect(fileIdx).toBeGreaterThanOrEqual(0);
    expect(args[fileIdx + 1]).toBe("/tmp/specs/leaf-argv.md");
    expect(capture.cwd).toBe("/tmp/wt-leaf-argv");
    expect(collected.length).toBe(2);
  });

  it("CursorAgentRunner error includes model and leaf ids", async () => {
    const capture: { cmd?: string; args?: readonly string[]; cwd?: string | undefined } = {};
    const stdoutLines = [
      JSON.stringify({ type: "system", subtype: "init", session_id: "abc" }),
    ];
    const spawn = makeFakeSpawn({ stdoutLines, exitCode: 17, capture });
    const runner = new CursorAgentRunner({ spawn });
    let captured: unknown = null;
    try {
      for await (const _ev of runner.run({
        model: "claude-opus-4.7",
        leaf: "verify-rollup",
        file: "/tmp/rollup.md",
      })) {
        // drain
      }
    } catch (err) {
      captured = err;
    }
    expect(captured).toBeInstanceOf(Error);
    const msg = (captured as Error).message;
    expect(msg).toMatch(/model=.* leaf=.*/);
    expect(msg).toContain("model=claude-opus-4.7");
    expect(msg).toContain("leaf=verify-rollup");
  });
});
