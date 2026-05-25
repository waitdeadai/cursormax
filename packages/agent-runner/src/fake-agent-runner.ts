import { AgentRunner, type AgentRunnerOptions, type StreamEvent } from "./types.js";

export type FakeScriptItem = StreamEvent | string;

export class FakeAgentRunner extends AgentRunner {
  readonly #script: readonly FakeScriptItem[];

  constructor(script: readonly FakeScriptItem[]) {
    super();
    this.#script = script;
  }

  async *run(_opts: AgentRunnerOptions): AsyncIterable<StreamEvent> {
    for (const item of this.#script) {
      yield typeof item === "string" ? (JSON.parse(item) as StreamEvent) : item;
    }
  }
}
