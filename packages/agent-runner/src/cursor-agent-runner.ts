import { spawn as nodeSpawn } from "node:child_process";
import {
  AgentRunner,
  type AgentRunnerOptions,
  type SpawnFactory,
  type SpawnedAgentProcess,
  type StreamEvent,
} from "./types.js";

const DEFAULT_BIN = "cursor-agent";

export interface CursorAgentRunnerOptions {
  readonly bin?: string;
  readonly spawn?: SpawnFactory;
}

const defaultSpawnFactory: SpawnFactory = (cmd, args, options) => {
  const child = nodeSpawn(cmd, args as string[], {
    cwd: options.cwd,
    env: options.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exitCode = new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve(code ?? 0));
  });
  const proc: SpawnedAgentProcess = {
    stdout: child.stdout,
    stderr: child.stderr,
    exitCode,
    kill: (sig) => {
      child.kill(sig);
    },
  };
  return proc;
};

export function buildCursorAgentArgs(opts: AgentRunnerOptions): string[] {
  const args: string[] = [
    "-p",
    "--force",
    "--output-format",
    "stream-json",
    "--model",
    opts.model,
    "--file",
    opts.file,
  ];
  if (opts.extraArgs && opts.extraArgs.length > 0) {
    args.push(...opts.extraArgs);
  }
  return args;
}

async function* iterateLines(
  source: AsyncIterable<string | Buffer> | NodeJS.ReadableStream,
): AsyncIterable<string> {
  let buf = "";
  for await (const chunk of source as AsyncIterable<string | Buffer>) {
    buf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    let idx = buf.indexOf("\n");
    while (idx !== -1) {
      const line = buf.slice(0, idx).replace(/\r$/, "");
      buf = buf.slice(idx + 1);
      if (line.length > 0) yield line;
      idx = buf.indexOf("\n");
    }
  }
  const tail = buf.trim();
  if (tail.length > 0) yield tail;
}

export class CursorAgentRunner extends AgentRunner {
  readonly #bin: string;
  readonly #spawn: SpawnFactory;

  constructor(opts: CursorAgentRunnerOptions = {}) {
    super();
    this.#bin = opts.bin ?? DEFAULT_BIN;
    this.#spawn = opts.spawn ?? defaultSpawnFactory;
  }

  buildArgs(opts: AgentRunnerOptions): string[] {
    return buildCursorAgentArgs(opts);
  }

  async *run(opts: AgentRunnerOptions): AsyncIterable<StreamEvent> {
    const args = buildCursorAgentArgs(opts);
    let proc: SpawnedAgentProcess;
    try {
      proc = this.#spawn(this.#bin, args, { cwd: opts.cwd });
    } catch (cause) {
      throw new Error(
        `cursor-agent spawn failed: model=${opts.model} leaf=${opts.leaf}: ${stringifyCause(cause)}`,
      );
    }

    const stderrChunks: string[] = [];
    const drainStderr = (async () => {
      if (!proc.stderr) return;
      for await (const chunk of proc.stderr as AsyncIterable<string | Buffer>) {
        stderrChunks.push(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
      }
    })().catch(() => {
      /* ignore stderr drain errors */
    });

    let parseError: Error | null = null;
    try {
      for await (const line of iterateLines(proc.stdout)) {
        try {
          yield JSON.parse(line) as StreamEvent;
        } catch (cause) {
          parseError = new Error(
            `cursor-agent stream parse failed: model=${opts.model} leaf=${opts.leaf}: ${stringifyCause(cause)} line=${truncate(line)}`,
          );
          break;
        }
      }
    } catch (cause) {
      throw new Error(
        `cursor-agent stream read failed: model=${opts.model} leaf=${opts.leaf}: ${stringifyCause(cause)}`,
      );
    }

    let exit: number;
    try {
      exit = await proc.exitCode;
    } catch (cause) {
      throw new Error(
        `cursor-agent exit failed: model=${opts.model} leaf=${opts.leaf}: ${stringifyCause(cause)}`,
      );
    }
    await drainStderr;

    if (parseError) {
      throw parseError;
    }

    if (exit !== 0) {
      throw new Error(
        `cursor-agent exited with non-zero status: model=${opts.model} leaf=${opts.leaf}: exit=${exit} stderr=${truncate(stderrChunks.join(""))}`,
      );
    }
  }
}

function stringifyCause(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === "string") return cause;
  try {
    return JSON.stringify(cause);
  } catch {
    return String(cause);
  }
}

function truncate(s: string, max = 200): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max)}…`;
}
