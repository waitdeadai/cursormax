import { describe, expect, it } from "vitest";
import { runPipeline } from "./index.js";
import type { AgentRunInput, AgentRunResult, AgentRunner } from "./index.js";

interface ScriptedReply {
  match: (input: AgentRunInput) => boolean;
  reply: (input: AgentRunInput) => AgentRunResult | Promise<AgentRunResult>;
}

class FakeAgentRunner implements AgentRunner {
  public readonly calls: AgentRunInput[] = [];
  constructor(private readonly script: ScriptedReply[]) {}
  async run(input: AgentRunInput): Promise<AgentRunResult> {
    this.calls.push(input);
    const handler = this.script.find((s) => s.match(input));
    if (!handler) {
      throw new Error(
        `no scripted reply for model=${input.model} leaf=${input.leafId}`,
      );
    }
    return handler.reply(input);
  }
}

const okEvents = (text: string): AgentRunResult => ({
  text,
  events: [
    { type: "system", subtype: "init" },
    { type: "assistant", text },
    { type: "result", text },
  ],
});

describe("runPipeline", () => {
  it("runPipeline completes all 6 phases with FakeAgentRunner", async () => {
    const decomposeJson = JSON.stringify({
      subSpecs: [
        { id: "leaf-a", goal: "build A" },
        { id: "leaf-b", goal: "build B" },
      ],
    });

    const runner = new FakeAgentRunner([
      {
        match: (i) => i.leafId === "deepresearch",
        reply: () => okEvents("research brief"),
      },
      {
        match: (i) => i.leafId === "decompose",
        reply: () => okEvents(decomposeJson),
      },
      {
        match: (i) => i.leafId === "specqa",
        reply: () => okEvents("specqa ok"),
      },
      {
        match: (i) => i.leafId.startsWith("fanout:"),
        reply: (i) => okEvents(`done ${i.leafId}`),
      },
      {
        match: (i) => i.leafId === "verify",
        reply: () => okEvents("verify ok"),
      },
      {
        match: (i) => i.leafId === "rollup-verify",
        reply: () => okEvents("rollup ok"),
      },
    ]);

    const result = await runPipeline({ goal: "demo goal", runner });

    expect(result.deepresearch).not.toBeNull();
    expect(result.decompose).not.toBeNull();
    expect(result.specqa).not.toBeNull();
    expect(result.fanout).not.toBeNull();
    expect(result.verify).not.toBeNull();
    expect(result.rollupVerify).not.toBeNull();
  });

  it("fanout invokes runner once per leaf", async () => {
    const decomposeJson = JSON.stringify({
      subSpecs: [
        { id: "leaf-1", goal: "g1" },
        { id: "leaf-2", goal: "g2" },
        { id: "leaf-3", goal: "g3" },
        { id: "leaf-4", goal: "g4" },
      ],
    });

    const runner = new FakeAgentRunner([
      {
        match: (i) => i.leafId === "decompose",
        reply: () => okEvents(decomposeJson),
      },
      {
        match: (i) => i.leafId.startsWith("fanout:"),
        reply: (i) => okEvents(`done ${i.leafId}`),
      },
      {
        match: () => true,
        reply: (i) => okEvents(`ok ${i.leafId}`),
      },
    ]);

    const result = await runPipeline({ goal: "demo goal", runner });

    const fanoutCalls = runner.calls.filter((c) =>
      c.leafId.startsWith("fanout:"),
    );
    expect(fanoutCalls).toHaveLength(4);
    expect(result.fanout.leaves).toHaveLength(4);
  });

  it("pipeline error carries model and leaf ids", async () => {
    const decomposeJson = JSON.stringify({
      subSpecs: [
        { id: "leaf-good", goal: "ok" },
        { id: "leaf-bad", goal: "boom" },
      ],
    });

    const runner = new FakeAgentRunner([
      {
        match: (i) => i.leafId === "decompose",
        reply: () => okEvents(decomposeJson),
      },
      {
        match: (i) => i.leafId === "fanout:leaf-bad",
        reply: () => {
          throw new Error("scripted failure");
        },
      },
      {
        match: () => true,
        reply: (i) => okEvents(`ok ${i.leafId}`),
      },
    ]);

    await expect(runPipeline({ goal: "demo", runner })).rejects.toThrow(
      /model=.* leaf=.*/,
    );
  });
});
