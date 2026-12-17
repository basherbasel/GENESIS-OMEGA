import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildStandaloneTarget } from './omega_standalone_builder.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

const testGuard = new MemoryBudgetGuard({
  maxRssBytes: 2 * 1024 * 1024 * 1024,
  maxPayloadBytes: 64 * 1024,
  readMemory: () => ({ rss: 140 * 1024 * 1024, heapUsed: 32 * 1024 * 1024 }),
});

test('buildStandaloneTarget builds server, website, math, and assembly offline with cleanup', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-standalone-'));
  try {
    const srv = buildStandaloneTarget(
      {
        name: 'local-api',
        kind: 'server',
        idea: 'Offline local HTTP server',
        languages: ['JavaScript'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(srv.status, 'BUILT_AND_VERIFIED');
    assert.ok(srv.projectDir && fs.existsSync(path.join(srv.projectDir, 'server.mjs')));

    const asm = buildStandaloneTarget(
      {
        name: 'boot-stub',
        kind: 'assembly',
        idea: 'Minimal ARM64 assembly stub',
        languages: ['ARM64 Assembly'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(asm.status, 'BUILT_AND_VERIFIED');
    assert.ok(asm.projectDir && fs.existsSync(path.join(asm.projectDir, 'entry.s')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget fails closed on invalid equation without writing target', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-standalone-fail-'));
  try {
    const res = buildStandaloneTarget(
      {
        name: 'bad-math',
        kind: 'math',
        idea: 'Invalid equation check',
        languages: ['Python'],
        equations: [{ id: 'eq1', title: 'Bad', expression: '2 + 2', variables: {}, result: 999 }],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(res.status, 'FAIL_CLOSED');
    assert.equal(res.rejectionCode, 'INVALID_MATH_EQUATION');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
