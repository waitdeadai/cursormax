export type StreamEvent = {
  type: string;
  [key: string]: unknown;
};

export interface AgentRunnerOptions {
  readonly model: string;
  readonly leaf: string;
  readonly file: string;
  readonly cwd?: string;
  readonly extraArgs?: readonly string[];
}

export interface SpawnedAgentProcess {
  readonly stdout: AsyncIterable<string | Buffer> | NodeJS.ReadableStream;
  readonly stderr?: AsyncIterable<string | Buffer> | NodeJS.ReadableStream;
  readonly exitCode: Promise<number>;
  kill?(signal?: NodeJS.Signals): void;
}

export type SpawnFactory = (
  cmd: string,
  args: readonly string[],
  options: { cwd?: string | undefined; env?: NodeJS.ProcessEnv },
) => SpawnedAgentProcess;

export abstract class AgentRunner {
  abstract run(opts: AgentRunnerOptions): AsyncIterable<StreamEvent>;
}
