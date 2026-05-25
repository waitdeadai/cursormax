import { runPipelineFake, runPipeline } from './pipeline.js';
import { routeLeaf, type Role } from './router.js';
import { classifyLeaf } from './classify.js';
import { runDoctor, formatDoctor } from './doctor.js';
import { parseStreamChunks } from './stream-parser.js';
import { indexTranscripts, searchTranscripts } from './memory.js';

const SUBCOMMANDS = [
  'ask',
  'run',
  'router',
  'classify',
  'stream-parser',
  'doctor',
  'memory',
] as const;
type Subcommand = (typeof SUBCOMMANDS)[number];

interface ParsedArgs {
  readonly positional: ReadonlyArray<string>;
  readonly flags: Readonly<Record<string, string | boolean>>;
}

function parseArgs(argv: ReadonlyArray<string>): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function helpText(): string {
  return [
    'cmx — cursormax CLI',
    '',
    'Usage: cmx <subcommand> [options]',
    '',
    'Subcommands:',
    '  ask             friendly entry; same engine as run',
    '  run             full pipeline: deepresearch → decompose → specqa → fanout → verify → rollup-verify',
    '  router          print the routing decision for a leaf (--leaf <id> --role <role>)',
    '  classify        print the bucket for a leaf (--leaf <text>)',
    '  stream-parser   read NDJSON from stdin and emit typed events as JSON lines',
    '  doctor          best-effort auth + usage diagnostics (auth, usage, agent-binary)',
    '  memory          index and search JSONL transcripts',
    '',
    'Common flags:',
    '  --fake          use the deterministic FakeAgentRunner (offline)',
    '  --goal <text>   goal for ask/run',
    '  --leaf <text>   leaf id or description (router/classify)',
    '  --role <role>   one of planner|verifier|specqa|exec|terminal|novel-security',
    '  --help, -h      show this help',
  ].join('\n');
}

async function cmdRun(args: ParsedArgs): Promise<number> {
  const goal = typeof args.flags.goal === 'string' ? args.flags.goal : args.positional[1] ?? 'untitled';
  const fake = Boolean(args.flags.fake);
  const result = fake
    ? await runPipelineFake({ goal, fake: true })
    : await runPipeline({ goal });
  process.stdout.write(JSON.stringify(result, null, 2));
  process.stdout.write('\n');
  return 0;
}

async function cmdRouter(args: ParsedArgs): Promise<number> {
  const leaf = typeof args.flags.leaf === 'string' ? args.flags.leaf : args.positional[1] ?? '';
  const roleRaw = typeof args.flags.role === 'string' ? args.flags.role : 'exec';
  const validRoles: ReadonlyArray<Role> = [
    'planner',
    'verifier',
    'specqa',
    'exec',
    'terminal',
    'novel-security',
  ];
  if (!validRoles.includes(roleRaw as Role)) {
    process.stderr.write(`unknown role: ${roleRaw}\n`);
    return 2;
  }
  const model = routeLeaf({ leaf, role: roleRaw as Role });
  process.stdout.write(`${model}\n`);
  return 0;
}

async function cmdClassify(args: ParsedArgs): Promise<number> {
  const leaf = typeof args.flags.leaf === 'string' ? args.flags.leaf : args.positional.slice(1).join(' ');
  const bucket = classifyLeaf({ leaf });
  process.stdout.write(`${bucket}\n`);
  return 0;
}

async function cmdDoctor(_args: ParsedArgs): Promise<number> {
  const report = await runDoctor();
  process.stdout.write(`${formatDoctor(report)}\n`);
  return report.exitCode;
}

async function cmdStreamParser(_args: ParsedArgs): Promise<number> {
  const chunks = async function* (): AsyncGenerator<Buffer> {
    for await (const chunk of process.stdin) {
      yield chunk as Buffer;
    }
  };
  for await (const evt of parseStreamChunks(chunks())) {
    process.stdout.write(`${JSON.stringify(evt)}\n`);
  }
  return 0;
}

async function cmdMemory(args: ParsedArgs): Promise<number> {
  const sub = args.positional[1] ?? 'index';
  const root = typeof args.flags.root === 'string' ? args.flags.root : process.cwd();
  if (sub === 'index') {
    const entries = await indexTranscripts({ root });
    process.stdout.write(`indexed ${entries.length} entries from ${root}\n`);
    return 0;
  }
  if (sub === 'search') {
    const query = typeof args.flags.query === 'string' ? args.flags.query : args.positional[2] ?? '';
    if (query.length === 0) {
      process.stderr.write('memory search requires --query <text>\n');
      return 2;
    }
    const limit = typeof args.flags.limit === 'string' ? Number(args.flags.limit) : 25;
    const matches = await searchTranscripts({ root, query, limit });
    for (const match of matches) {
      process.stdout.write(`${JSON.stringify(match)}\n`);
    }
    return 0;
  }
  process.stderr.write(`unknown memory subcommand: ${sub}\n`);
  return 2;
}

async function cmdAsk(args: ParsedArgs): Promise<number> {
  return cmdRun(args);
}

export async function runCli(argv: ReadonlyArray<string>): Promise<number> {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
    process.stdout.write(`${helpText()}\n`);
    return 0;
  }
  const sub = argv[0] as Subcommand;
  if (!SUBCOMMANDS.includes(sub)) {
    process.stderr.write(`unknown subcommand: ${sub}\n`);
    process.stderr.write(`${helpText()}\n`);
    return 2;
  }
  const parsed = parseArgs(argv);
  switch (sub) {
    case 'ask':
      return cmdAsk(parsed);
    case 'run':
      return cmdRun(parsed);
    case 'router':
      return cmdRouter(parsed);
    case 'classify':
      return cmdClassify(parsed);
    case 'stream-parser':
      return cmdStreamParser(parsed);
    case 'doctor':
      return cmdDoctor(parsed);
    case 'memory':
      return cmdMemory(parsed);
    default: {
      const exhaustive: never = sub;
      throw new Error(`unhandled subcommand: ${String(exhaustive)}`);
    }
  }
}
