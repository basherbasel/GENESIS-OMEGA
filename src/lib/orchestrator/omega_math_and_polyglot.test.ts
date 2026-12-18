import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSoftwareCompanySystem,
  evaluateDeterministicExpression,
  verifyAssemblyArtifact,
} from './omega_math_and_polyglot.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

const lightweightGuard = new MemoryBudgetGuard({
  maxRssBytes: 2 * 1024 * 1024 * 1024,
  maxPayloadBytes: 64 * 1024,
  readMemory: () => ({ rss: 150 * 1024 * 1024, heapUsed: 32 * 1024 * 1024 }),
});

test('evaluateDeterministicExpression evaluates arithmetic and variables safely', () => {
  const val = evaluateDeterministicExpression('(throughput * latency_ms) / 1000 + base', {
    throughput: 250,
    latency_ms: 40,
    base: 5,
  });
  assert.equal(val, 15);
});

test('verifyAssemblyArtifact tracks sectionsSeen, directiveCount, and rejects unsafe instructions', () => {
  const okAsm = verifyAssemblyArtifact(
    '.section .text\n.global _start\n_start:\n  mov x0, x1\n  ret\n.section .rodata\n.asciz "ok"\n'
  );
  assert.equal(okAsm.valid, true);
  assert.ok(okAsm.directiveCount >= 3);
  assert.ok(okAsm.instructionCount >= 2);
  assert.ok(okAsm.sectionsSeen.includes('.text'));
  assert.ok(okAsm.sectionsSeen.includes('.rodata'));

  const badAsm = verifyAssemblyArtifact('_start:\n  syscall\n  ret\n');
  assert.equal(badAsm.valid, false);
  assert.ok(badAsm.reasons.some((r) => r.includes('Restricted system/privileged instruction')));
});

test('buildSoftwareCompanySystem verifies multi-track engineers, equations, algorithms and assembly', () => {
  const report = buildSoftwareCompanySystem(
    {
      projectName: 'Omega-Edge-Engine',
      idea: 'Build a deterministic local compute and systems engine',
      requestedLanguages: ['ARM64 Assembly', 'C++', 'TypeScript', 'SQL'],
      requirements: ['Deterministic execution', 'Bounded RAM usage'],
      materialsAndReferences: ['IEEE-754 floating-point spec', 'POSIX/Win32 runtime docs'],
      equations: [
        {
          id: 'eq-latency',
          title: 'Total cycle time',
          expression: 'cycles / freq_mhz',
          variables: { cycles: 500, freq_mhz: 250 },
          result: 2,
          unit: 'us',
        },
      ],
      algorithms: [
        {
          name: 'Topological Dependency Scheduler',
          timeComplexity: 'O(V + E)',
          spaceComplexity: 'O(V)',
          deterministic: true,
          stepsSummary: ['Compute in-degrees', 'Emit zero-indegree nodes in lexicographic order'],
        },
      ],
      artifacts: [
        { path: 'src/kernel/entry.s', code: '.global _start\n_start:\n  ret\n', language: 'ARM64 Assembly' },
        { path: 'src/core/engine.cpp', code: 'int add(int a, int b) { return a + b; }\n', language: 'C++' },
      ],
    },
    { guard: lightweightGuard }
  );

  assert.equal(report.status, 'VERIFIED');
  assert.equal(report.evaluatedEquations[0].result, 2);
  assert.ok(report.assignedEngineers.length >= 2);
});

test('buildSoftwareCompanySystem stops on circuit breaker when error signature repeats', () => {
  let calls = 0;
  const report = buildSoftwareCompanySystem(
    {
      projectName: 'Circuit-Breaker-Check',
      idea: 'Verify circuit breaker halts identical error signature',
      requestedLanguages: ['TypeScript'],
      requirements: ['No hardcoded secrets'],
      materialsAndReferences: ['Secret hygiene policy'],
      equations: [],
      algorithms: [
        {
          name: 'Breaker Guard',
          timeComplexity: 'O(1)',
          spaceComplexity: 'O(1)',
          deterministic: true,
          stepsSummary: ['Stop when repeated finding signature matches last attempt'],
        },
      ],
      artifacts: [
        {
          path: 'src/config.ts',
          code: `export const api_key = "${['AKIA', '1234567890ABCDEF'].join('')}";\n`,
          language: 'TypeScript',
        },
      ],
    },
    {
      guard: lightweightGuard,
      maxHealAttempts: 2,
      heal: (_findings, artifacts) => {
        calls += 1;
        return artifacts.map((a) => ({ ...a }));
      },
    }
  );

  assert.equal(report.status, 'FAIL_CLOSED');
  assert.equal(report.rejectionCode, 'UNSAFE_ARTIFACT');
  assert.equal(calls, 1);
  assert.equal(report.healAttempts, 1);
});
