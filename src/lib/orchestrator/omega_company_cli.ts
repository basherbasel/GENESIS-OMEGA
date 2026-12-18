import { buildSoftwareCompanySystem, type FullCompanyBuildInput } from './omega_math_and_polyglot.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

export function runCompanyCliFromJson(rawJson: string): {
  exitCode: 0 | 1;
  output: string;
} {
  const guard = new MemoryBudgetGuard();
  try {
    guard.assertPayloadSize(rawJson, 'cli_json_input');
    const parsed = JSON.parse(rawJson) as FullCompanyBuildInput;
    const report = buildSoftwareCompanySystem(parsed, { guard });
    const exitCode: 0 | 1 = report.status === 'VERIFIED' ? 0 : 1;
    return {
      exitCode,
      output: JSON.stringify(report, null, 2),
    };
  } catch (err) {
    return {
      exitCode: 1,
      output: JSON.stringify(
        {
          status: 'FAIL_CLOSED',
          rejectionCode: (err as { code?: string }).code ?? 'INVALID_CLI_INPUT',
          message: (err as Error).message,
        },
        null,
        2
      ),
    };
  }
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.toLowerCase().endsWith('omega_company_cli.ts');

if (isDirectEntry) {
  const samplePayload = JSON.stringify({
    projectName: 'Omega-Local-Check',
    idea: 'Verify local company engine CLI with bounded memory',
    requestedLanguages: ['TypeScript', 'Python', 'C++', 'ARM64 Assembly'],
    requirements: ['Zero cloud calls', 'Bounded RAM'],
    materialsAndReferences: ['Local runtime spec'],
    equations: [
      {
        id: 'eq-1',
        title: 'Ratio check',
        expression: 'a + b',
        variables: { a: 3, b: 4 },
        result: 7,
      },
    ],
    algorithms: [
      {
        name: 'Linear Guard Check',
        timeComplexity: 'O(n)',
        spaceComplexity: 'O(1)',
        deterministic: true,
        stepsSummary: ['Validate inputs and artifacts'],
      },
    ],
    artifacts: [],
  });

  const res = runCompanyCliFromJson(samplePayload);
  process.stdout.write(`${res.output}\n`);
  process.exitCode = res.exitCode;
}
