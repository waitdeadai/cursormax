export interface StreamEvent {
  type: string;
  subtype?: string;
  text?: string;
  [key: string]: unknown;
}

export interface AgentRunInput {
  model: string;
  leafId: string;
  file?: string;
  cwd?: string;
}

export interface AgentRunResult {
  text: string;
  events: StreamEvent[];
}

export interface AgentRunner {
  run(input: AgentRunInput): Promise<AgentRunResult>;
}

export interface PhaseResult {
  text: string;
  events: StreamEvent[];
}

export interface SubSpec {
  id: string;
  goal: string;
}

export interface DecomposeResult extends PhaseResult {
  subSpecs: SubSpec[];
}

export interface FanoutLeafResult {
  leafId: string;
  model: string;
  text: string;
  events: StreamEvent[];
}

export interface FanoutResult {
  leaves: FanoutLeafResult[];
}

export interface PipelineModels {
  planner: string;
  exec: string;
  verifier: string;
}

export interface PipelineInput {
  goal: string;
  runner: AgentRunner;
  cwd?: string;
  models?: Partial<PipelineModels>;
}

export interface PipelineResult {
  deepresearch: PhaseResult;
  decompose: DecomposeResult;
  specqa: PhaseResult;
  fanout: FanoutResult;
  verify: PhaseResult;
  rollupVerify: PhaseResult;
}

const DEFAULT_MODELS: PipelineModels = {
  planner: "claude-opus-4.7",
  exec: "composer-2.5",
  verifier: "claude-opus-4.7",
};

async function runPhase(
  runner: AgentRunner,
  model: string,
  leafId: string,
  cwd: string | undefined,
): Promise<PhaseResult> {
  try {
    const result = await runner.run({ model, leafId, cwd });
    return { text: result.text, events: result.events };
  } catch (err) {
    const cause = err instanceof Error ? err.message : String(err);
    throw new Error(`model=${model} leaf=${leafId}: ${cause}`);
  }
}

function parseDecompose(text: string): SubSpec[] {
  try {
    const parsed: unknown = JSON.parse(text);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      "subSpecs" in parsed &&
      Array.isArray((parsed as { subSpecs: unknown }).subSpecs)
    ) {
      const raw = (parsed as { subSpecs: unknown[] }).subSpecs;
      const out: SubSpec[] = [];
      for (const item of raw) {
        if (
          item !== null &&
          typeof item === "object" &&
          typeof (item as { id?: unknown }).id === "string" &&
          typeof (item as { goal?: unknown }).goal === "string"
        ) {
          out.push({
            id: (item as { id: string }).id,
            goal: (item as { goal: string }).goal,
          });
        }
      }
      return out;
    }
  } catch {
    // fall through to empty
  }
  return [];
}

export async function runPipeline(
  input: PipelineInput,
): Promise<PipelineResult> {
  const models: PipelineModels = { ...DEFAULT_MODELS, ...input.models };
  const { runner, cwd } = input;

  const deepresearch = await runPhase(
    runner,
    models.exec,
    "deepresearch",
    cwd,
  );

  const decomposeRaw = await runPhase(runner, models.planner, "decompose", cwd);
  const subSpecs = parseDecompose(decomposeRaw.text);
  const decompose: DecomposeResult = {
    text: decomposeRaw.text,
    events: decomposeRaw.events,
    subSpecs,
  };

  const specqa = await runPhase(runner, models.planner, "specqa", cwd);

  const leafPromises = subSpecs.map(async (s): Promise<FanoutLeafResult> => {
    const leafId = `fanout:${s.id}`;
    const r = await runPhase(runner, models.exec, leafId, cwd);
    return {
      leafId: s.id,
      model: models.exec,
      text: r.text,
      events: r.events,
    };
  });
  const leaves = await Promise.all(leafPromises);
  const fanout: FanoutResult = { leaves };

  const verify = await runPhase(runner, models.verifier, "verify", cwd);
  const rollupVerify = await runPhase(
    runner,
    models.verifier,
    "rollup-verify",
    cwd,
  );

  return { deepresearch, decompose, specqa, fanout, verify, rollupVerify };
}
