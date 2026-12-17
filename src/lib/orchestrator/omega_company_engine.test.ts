import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeCompanyPipeline } from './omega_company_engine.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

const safeGuard = new MemoryBudgetGuard({
  maxRssBytes: 2 * 1024 * 1024 * 1024,
  maxPayloadBytes: 64 * 1024,
  readMemory: () => ({ rss: 180 * 1024 * 1024, heapUsed: 40 * 1024 * 1024 }),
});

test('executeCompanyPipeline passes with experts, dual-language engineers and clean code', () => {
  const res = executeCompanyPipeline(
    {
      idea: 'Build a fast local calculator CLI',
      targetLanguages: ['Python', 'Rust'],
      requirements: ['Parse expressions safely', 'Zero cloud calls'],
      materialsAndLibs: ['Node.js >= 20', 'stdlib only'],
      algorithmsAndEquations: ['Shunting-yard algorithm O(n)'],
      files: [{ path: 'src/calc.py', content: 'def add(a, b):\n    return a + b\n' }],
    },
    { guard: safeGuard }
  );
  assert.equal(res.status, 'VERIFIED');
  assert.equal(res.securityFindings.length, 0);
  assert.ok(res.selectedEngineers.length >= 2);
});

test('executeCompanyPipeline fails closed when expert laws are missing', () => {
  const res = executeCompanyPipeline(
    {
      idea: 'Incomplete idea',
      targetLanguages: ['TypeScript'],
      requirements: [],
      materialsAndLibs: [],
      algorithmsAndEquations: [],
      files: [{ path: 'src/index.ts', content: 'export const x = 1;\n' }],
    },
    { guard: safeGuard }
  );
  assert.equal(res.status, 'FAIL_CLOSED');
  assert.equal(res.reason, 'EXPERT_LAWS_REJECTED');
});

test('security breaker detects unsafe eval and self-healing fixes it', () => {
  const res = executeCompanyPipeline(
    {
      idea: 'Fix unsafe eval',
      targetLanguages: ['TypeScript'],
      requirements: ['Safe computation'],
      materialsAndLibs: ['TypeScript'],
      algorithmsAndEquations: ['Direct arithmetic'],
      files: [{ path: 'src/run.ts', content: 'export const run = (s: string) => eval(s);\n' }],
    },
    {
      guard: safeGuard,
      heal: (_findings, files) =>
        files.map((f) => ({ ...f, content: 'export const run = (s: string) => s.trim();\n' })),
    }
  );
  assert.equal(res.status, 'VERIFIED');
  assert.equal(res.healAttempts, 1);
});

test('security breaker fails closed on path traversal without healing', () => {
  const res = executeCompanyPipeline(
    {
      idea: 'Traversal test',
      targetLanguages: ['Python'],
      requirements: ['Reject traversal'],
      materialsAndLibs: ['Python'],
      algorithmsAndEquations: ['Path normalization'],
      files: [{ path: '../etc/passwd', content: 'blocked' }],
    },
    { guard: safeGuard }
  );
  assert.equal(res.status, 'FAIL_CLOSED');
  assert.equal(res.reason, 'SECURITY_BREAKER_REJECTED');
});

test('executeCompanyPipeline fails closed with EXECUTION_TIMEOUT when maxDurationMs is exceeded', () => {
  const res = executeCompanyPipeline(
    {
      idea: 'Timeout enforcement check',
      targetLanguages: ['TypeScript'],
      requirements: ['Bounded execution duration'],
      materialsAndLibs: ['Runtime deadline spec'],
      algorithmsAndEquations: ['Deadline check'],
      files: [{ path: 'src/slow.ts', content: 'export const run = (s: string) => eval(s);\n' }],
    },
    {
      guard: safeGuard,
      maxDurationMs: 1,
      heal: (_findings, files) => {
        const until = Date.now() + 10;
        while (Date.now() < until) {
          // busy-wait briefly to exceed 1ms budget deterministically
        }
        return files.map((f) => ({ ...f, content: 'export const run = (s: string) => s.trim();\n' }));
      },
    }
  );

  assert.equal(res.status, 'FAIL_CLOSED');
  assert.equal(res.reason, 'EXECUTION_TIMEOUT');
});
