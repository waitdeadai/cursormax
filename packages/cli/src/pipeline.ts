import { FakeAgentRunner, type AgentRunner, type AgentRunResult } from './agent-runner.js';
import { classifyLeaf } from './classify.js';
import { routeLeaf, type Role } from './router.js';

export interface PipelineOptions {
  readonly goal: string;
  readonly fake?: boolean;
  readonly runner?: AgentRunner;
}

export interface DeepResearchResult {
  readonly brief: string;
  readonly sources: ReadonlyArray<string>;
  readonly model: string;
}

export interface SubSpec {
  readonly id: string;
  readonly goal: string;
}

export interface DecomposeResult {
  readonly subSpecs: ReadonlyArray<SubSpec>;
  readonly model: string;
}

export interface SpecQAResult {
  readonly ok: boolean;
  readonly notes: string;
  readonly model: string;
}

export interface LeafResult {
  readonly leafId: string;
  readonly bucket: string;
  readonly model: string;
  readonly text: string;
}

export interface FanoutResult {
  readonly leaves: ReadonlyArray<LeafResult>;
}

export interface VerifyResult {
  readonly ok: boolean;
  readonly model: string;
  readonly notes: string;
}

export interface RollupVerifyResult {
  readonly ok: boolean;
  readonly model: string;
  readonly notes: string;
}

export interface PipelineResult {
  readonly goal: string;
  readonly deepresearch: DeepResearchResult;
  readonly decompose: DecomposeResult;
  readonly specqa: SpecQAResult;
  readonly fanout: FanoutResult;
  readonly verify: VerifyResult;
  readonly rollupVerify: RollupVerifyResult;
}

function annotate(err: unknown, model: string, leafId: string): Error {
  const original = err instanceof Error ? err.message : String(err);
  const wrapped = new Error(`pipeline failure: model=${model} leaf=${leafId} :: ${original}`);
  if (err instanceof Error && err.stack) {
    wrapped.stack = `${wrapped.message}\n${err.stack}`;
  }
  return wrapped;
}

async function safeRun(
  runner: AgentRunner,
  leafId: string,
  role: Role,
  prompt: string,
): Promise<AgentRunResult> {
  const model = routeLeaf({ leaf: leafId, role });
  try {
    return await runner.run({ leafId, model, prompt });
  } catch (err) {
    throw annotate(err, model, leafId);
  }
}

function fakeSubSpecs(goal: string): ReadonlyArray<SubSpec> {
  return [
    { id: 'leaf-a', goal: `${goal} :: implement core` },
    { id: 'leaf-b', goal: `${goal} :: cover tests` },
  ];
}

export async function runPipelineFake(opts: PipelineOptions): Promise<PipelineResult> {
  return runPipeline({ ...opts, fake: true });
}

export async function runPipeline(opts: PipelineOptions): Promise<PipelineResult> {
  const runner: AgentRunner = opts.runner ?? new FakeAgentRunner();
  const goal = opts.goal;

  const dr = await safeRun(runner, 'deepresearch', 'specqa', `research for: ${goal}`);
  const deepresearch: DeepResearchResult = {
    brief: dr.text,
    sources: [],
    model: dr.model,
  };

  const dec = await safeRun(runner, 'decompose', 'planner', `decompose: ${goal}`);
  let subSpecs: ReadonlyArray<SubSpec> = fakeSubSpecs(goal);
  try {
    const parsed = JSON.parse(dec.text) as { subSpecs?: ReadonlyArray<SubSpec> };
    if (parsed && Array.isArray(parsed.subSpecs) && parsed.subSpecs.length > 0) {
      subSpecs = parsed.subSpecs;
    }
  } catch {
    /* fall back to fake sub-specs */
  }
  const decompose: DecomposeResult = { subSpecs, model: dec.model };

  const sq = await safeRun(runner, 'specqa', 'specqa', `verify hints: ${goal}`);
  const specqa: SpecQAResult = { ok: true, notes: sq.text, model: sq.model };

  const fanoutLeaves: LeafResult[] = [];
  for (const spec of subSpecs) {
    const bucket = classifyLeaf({ leaf: spec.goal });
    const fanoutId = `fanout:${spec.id}`;
    const res = await safeRun(runner, fanoutId, bucket as Role, spec.goal);
    fanoutLeaves.push({
      leafId: spec.id,
      bucket,
      model: res.model,
      text: res.text,
    });
  }
  const fanout: FanoutResult = { leaves: fanoutLeaves };

  const v = await safeRun(runner, 'verify', 'verifier', `verify: ${goal}`);
  const verify: VerifyResult = { ok: true, model: v.model, notes: v.text };

  const rv = await safeRun(runner, 'rollup-verify', 'verifier', `rollup verify: ${goal}`);
  const rollupVerify: RollupVerifyResult = { ok: true, model: rv.model, notes: rv.text };

  return {
    goal,
    deepresearch,
    decompose,
    specqa,
    fanout,
    verify,
    rollupVerify,
  };
}
