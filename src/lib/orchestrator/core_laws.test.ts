import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';
import {
  assertCoreLaws,
  checkCoreLaws,
  CORE_LAWS,
  CoreLawError,
  type CoreLawSubject,
} from './core_laws.js';
import { executeCompanyPipeline } from './omega_company_engine.js';

const safeGuard = new MemoryBudgetGuard({
  maxRssBytes: 2 * 1024 * 1024 * 1024,
  maxPayloadBytes: 64 * 1024,
  maxContextBytes: 128 * 1024,
  readMemory: () => ({ rss: 180 * 1024 * 1024, heapUsed: 40 * 1024 * 1024 }),
});

function validSubject(overrides: Partial<CoreLawSubject> = {}): CoreLawSubject {
  return {
    idea: 'Build a deterministic local calculator CLI',
    requirements: ['Parse arithmetic safely', 'Zero cloud calls'],
    materialsAndLibs: ['Node.js >= 20', 'stdlib only'],
    algorithmsAndEquations: ['Shunting-yard algorithm O(n)'],
    artifacts: [{ path: 'src/calc.ts', content: 'export const add = (a: number, b: number) => a + b;\n' }],
    ...overrides,
  };
}

test('checkCoreLaws passes a complete local subject and reports all laws', () => {
  const report = checkCoreLaws(validSubject(), { guard: safeGuard });
  assert.equal(report.passed, true);
  assert.deepEqual(report.violations, []);
  assert.deepEqual(report.laws, CORE_LAWS.map((law) => law.id));
  assert.ok(report.totalContextBytes > 0);
  assert.equal(report.snapshot.withinBudget, true);
});

test('checkCoreLaws fails closed on incomplete or placeholder specifications', () => {
  const report = checkCoreLaws(
    {
      idea: '   ',
      requirements: [],
      materialsAndLibs: ['TODO'],
      algorithmsAndEquations: ['TBD'],
      artifacts: [],
    },
    { guard: safeGuard }
  );
  assert.equal(report.passed, false);
  const completeness = report.violations.filter((v) => v.law === 'COMPLETE_SPECIFICATION');
  assert.equal(completeness.length, 4);
});

test('checkCoreLaws rejects cloud opt-in and cloud SDK references in artifacts', () => {
  const optIn = checkCoreLaws(validSubject({ allowCloud: true }), { guard: safeGuard });
  assert.equal(optIn.passed, false);
  assert.ok(optIn.violations.some((v) => v.law === 'LOCAL_ONLY_EXECUTION'));

  const artifact = checkCoreLaws(
    validSubject({
      artifacts: [
        {
          path: 'src/cloud.ts',
          content: "import { GoogleGenAI } from '@google/genai';\nexport const client = new GoogleGenAI({});\n",
        },
        {
          path: 'src/openai.ts',
          content: "const res = await fetch('https://api.openai.com/v1/models');\n",
        },
      ],
    }),
    { guard: safeGuard }
  );
  assert.equal(artifact.passed, false);
  const localOnly = artifact.violations.filter((v) => v.law === 'LOCAL_ONLY_EXECUTION');
  assert.equal(localOnly.length, 2);
});

test('checkCoreLaws enforces bounded payload and context budgets without throwing', () => {
  const guard = new MemoryBudgetGuard({
    maxRssBytes: 1024 * 1024,
    maxPayloadBytes: 16,
    maxContextBytes: 24,
    readMemory: () => ({ rss: 1024, heapUsed: 512 }),
  });

  const payload = checkCoreLaws(
    validSubject({ artifacts: [{ path: 'big.txt', content: 'x'.repeat(17) }] }),
    { guard }
  );
  assert.equal(payload.passed, false);
  assert.ok(payload.violations.some((v) => v.law === 'BOUNDED_CONTEXT' && v.message.includes('PAYLOAD_LIMIT_EXCEEDED')));

  const context = checkCoreLaws(
    validSubject({
      artifacts: [{ path: 'a.txt', content: 'x'.repeat(13) }],
      contextSlices: [{ label: 'slice-b', content: 'y'.repeat(12) }],
    }),
    { guard }
  );
  assert.equal(context.passed, false);
  assert.ok(context.violations.some((v) => v.law === 'BOUNDED_CONTEXT' && v.message.includes('CONTEXT_LIMIT_EXCEEDED')));

  const overRss = new MemoryBudgetGuard({
    maxRssBytes: 100,
    readMemory: () => ({ rss: 101, heapUsed: 10 }),
  });
  const memory = checkCoreLaws(validSubject(), { guard: overRss });
  assert.equal(memory.passed, false);
  assert.ok(memory.violations.some((v) => v.law === 'BOUNDED_CONTEXT' && v.message.includes('exceeds ceiling')));
});

test('checkCoreLaws rejects unverifiable execution claims and requires evidence when requested', () => {
  const verifiedWithoutRun = checkCoreLaws(
    validSubject({ execution: { executed: false, verified: true, evidence: 'claimed pass' } }),
    { guard: safeGuard }
  );
  assert.equal(verifiedWithoutRun.passed, false);
  assert.ok(verifiedWithoutRun.violations.some((v) => v.law === 'TRUTHFUL_EXECUTION'));

  const runWithoutVerify = checkCoreLaws(
    validSubject({ execution: { executed: true, verified: false, evidence: 'exit 1' } }),
    { guard: safeGuard }
  );
  assert.equal(runWithoutVerify.passed, false);

  const missingEvidence = checkCoreLaws(
    validSubject({ execution: { executed: true, verified: true, evidence: '   ' } }),
    { guard: safeGuard }
  );
  assert.equal(missingEvidence.passed, false);

  const required = checkCoreLaws(validSubject(), { guard: safeGuard, requireExecution: true });
  assert.equal(required.passed, false);
  assert.ok(required.violations.some((v) => v.law === 'TRUTHFUL_EXECUTION'));

  const real = checkCoreLaws(
    validSubject({ execution: { executed: true, verified: true, evidence: 'node calc.ts -> exit 0' } }),
    { guard: safeGuard, requireExecution: true }
  );
  assert.equal(real.passed, true);
});

test('assertCoreLaws throws CoreLawError carrying the fail-closed report', () => {
  assert.throws(
    () => assertCoreLaws(validSubject({ allowCloud: true }), { guard: safeGuard }),
    (err: unknown) =>
      err instanceof CoreLawError &&
      err.code === 'CORE_LAWS_REJECTED' &&
      err.report.passed === false &&
      err.report.violations.some((v) => v.law === 'LOCAL_ONLY_EXECUTION')
  );
});

test('executeCompanyPipeline enforces core laws and fails closed on oversized payloads', () => {
  const base = {
    idea: 'Local calculator CLI',
    targetLanguages: ['TypeScript'],
    requirements: ['Parse arithmetic safely'],
    materialsAndLibs: ['TypeScript stdlib'],
    algorithmsAndEquations: ['Deterministic arithmetic'],
    files: [{ path: 'src/calc.ts', content: 'export const add = (a: number, b: number) => a + b;\n' }],
  };

  const cloud = executeCompanyPipeline(
    {
      ...base,
      files: [{ path: 'src/cloud.ts', content: "import { GoogleGenAI } from '@google/genai';\n" }],
    },
    { guard: safeGuard }
  );
  assert.equal(cloud.status, 'FAIL_CLOSED');
  assert.equal(cloud.reason, 'CORE_LAWS_REJECTED');
  assert.ok(cloud.coreLawViolations?.some((v) => v.law === 'LOCAL_ONLY_EXECUTION'));

  const smallGuard = new MemoryBudgetGuard({
    maxRssBytes: 1024 * 1024,
    maxPayloadBytes: 16,
    maxContextBytes: 32,
    readMemory: () => ({ rss: 1024, heapUsed: 512 }),
  });
  const oversized = executeCompanyPipeline(
    { ...base, files: [{ path: 'src/big.ts', content: 'x'.repeat(32) }] },
    { guard: smallGuard }
  );
  assert.equal(oversized.status, 'FAIL_CLOSED');
  assert.equal(oversized.reason, 'PAYLOAD_LIMIT_EXCEEDED');

  const requiresRun = executeCompanyPipeline(base, { guard: safeGuard, requireExecution: true });
  assert.equal(requiresRun.status, 'FAIL_CLOSED');
  assert.equal(requiresRun.reason, 'CORE_LAWS_REJECTED');

  const verified = executeCompanyPipeline(
    { ...base, execution: { executed: true, verified: true, evidence: 'tsc --noEmit exit 0' } },
    { guard: safeGuard, requireExecution: true }
  );
  assert.equal(verified.status, 'VERIFIED');
});
