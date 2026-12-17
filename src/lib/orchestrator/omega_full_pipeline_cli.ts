import fs from 'node:fs';
import path from 'node:path';
import { createProjectBlueprint } from './omega_project_blueprint.js';
import { buildStandaloneTarget, type ProjectTargetKind } from './omega_standalone_builder.js';
import { verifyGeneratedWorkspace } from './omega_workspace_verifier.js';
import { parseCliArgs } from './omega_studio_cli.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

export function runFullAutonomousPipeline(input: {
  kind: ProjectTargetKind;
  name: string;
  idea: string;
  languages: string[];
  outputRootDir?: string;
}) {
  const guard = new MemoryBudgetGuard();
  const blueprint = createProjectBlueprint(input);

  const built = buildStandaloneTarget(
    {
      kind: blueprint.kind,
      name: blueprint.projectName,
      idea: blueprint.idea,
      languages: blueprint.languages,
      outputRootDir: input.outputRootDir,
      maxDurationMs: blueprint.maxDurationMs,
    },
    guard
  );

  if (built.status !== 'BUILT_AND_VERIFIED' || !built.projectDir) {
    return {
      status: 'FAIL_CLOSED' as const,
      stage: 'BUILD',
      blueprint,
      built,
    };
  }

  const verification = verifyGeneratedWorkspace(built.projectDir, guard);
  const finalReport = {
    status: verification.ok ? ('VERIFIED_END_TO_END' as const) : ('FAIL_CLOSED' as const),
    stage: verification.ok ? 'COMPLETE' : 'VERIFY',
    timestamp: new Date().toISOString(),
    blueprint,
    generatedFiles: built.generatedFiles,
    verification,
  };

  fs.writeFileSync(
    path.join(built.projectDir, 'BUILD_REPORT.json'),
    JSON.stringify(finalReport, null, 2),
    'utf8'
  );

  return finalReport;
}

const isMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.toLowerCase().endsWith('omega_full_pipeline_cli.ts');

if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  const result = runFullAutonomousPipeline(args);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.status === 'VERIFIED_END_TO_END' ? 0 : 1;
}
