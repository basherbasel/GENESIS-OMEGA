import { buildStandaloneTarget, type ProjectTargetKind } from './omega_standalone_builder.js';

const VALID_KINDS: readonly ProjectTargetKind[] = [
  'project',
  'app',
  'program',
  'server',
  'website',
  'script',
  'code',
  'data',
  'math',
  'assembly',
];

export function parseCliArgs(argv: string[]): {
  kind: ProjectTargetKind;
  name: string;
  idea: string;
  languages: string[];
} {
  let kind: ProjectTargetKind = 'project';
  let name = 'omega-build';
  let idea = 'Offline standalone software target';
  let languages: string[] = ['TypeScript', 'Python'];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--kind' && next && VALID_KINDS.includes(next as ProjectTargetKind)) {
      kind = next as ProjectTargetKind;
      i += 1;
    } else if (arg === '--name' && next) {
      name = next;
      i += 1;
    } else if (arg === '--idea' && next) {
      idea = next;
      i += 1;
    } else if (arg === '--langs' && next) {
      languages = next.split(',').map((s) => s.trim()).filter(Boolean);
      i += 1;
    }
  }

  return { kind, name, idea, languages };
}

const isMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.toLowerCase().endsWith('omega_studio_cli.ts');

if (isMain) {
  const parsed = parseCliArgs(process.argv.slice(2));
  const res = buildStandaloneTarget({
    kind: parsed.kind,
    name: parsed.name,
    idea: parsed.idea,
    languages: parsed.languages,
  });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  process.exitCode = res.status === 'BUILT_AND_VERIFIED' ? 0 : 1;
}
