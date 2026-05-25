export type StreamEvent =
  | { readonly type: 'system'; readonly subtype: string; readonly text?: string }
  | { readonly type: 'thinking'; readonly text: string }
  | { readonly type: 'assistant'; readonly text: string }
  | { readonly type: 'user'; readonly text: string }
  | { readonly type: 'tool_use'; readonly name: string; readonly input?: unknown }
  | { readonly type: 'result'; readonly text: string };

export interface AgentRunInput {
  readonly leafId: string;
  readonly model: string;
  readonly prompt: string;
  readonly cwd?: string;
  readonly extraArgs?: ReadonlyArray<string>;
}

export interface AgentRunResult {
  readonly leafId: string;
  readonly model: string;
  readonly text: string;
  readonly events: ReadonlyArray<StreamEvent>;
}

export interface AgentRunner {
  run(input: AgentRunInput): Promise<AgentRunResult>;
}

export class FakeAgentRunner implements AgentRunner {
  public readonly calls: AgentRunInput[] = [];
  async run(input: AgentRunInput): Promise<AgentRunResult> {
    this.calls.push(input);
    const text = `[fake ${input.model}] ${input.leafId}`;
    return {
      leafId: input.leafId,
      model: input.model,
      text,
      events: [
        { type: 'system', subtype: 'init' },
        { type: 'assistant', text },
        { type: 'result', text },
      ],
    };
  }
}
