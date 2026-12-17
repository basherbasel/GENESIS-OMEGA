import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryBudgetGuard, MemoryBudgetError } from './memory_guard.js';

test('MemoryBudgetGuard allows operations within the 2GB RAM ceiling', () => {
  const guard = new MemoryBudgetGuard({
    maxRssBytes: 2 * 1024 * 1024 * 1024,
    maxPayloadBytes: 1024,
    readMemory: () => ({ rss: 256 * 1024 * 1024, heapUsed: 64 * 1024 * 1024 }),
  });
  const snap = guard.assertWithinBudget('unit_test');
  assert.equal(snap.withinBudget, true);
  assert.equal(guard.assertPayloadSize('hello world', 'msg'), 11);
});

test('MemoryBudgetGuard fails closed with MEMORY_BUDGET_EXCEEDED over ceiling', () => {
  const guard = new MemoryBudgetGuard({
    maxRssBytes: 1000,
    readMemory: () => ({ rss: 1500, heapUsed: 500 }),
  });
  assert.throws(
    () => guard.assertWithinBudget('over_limit'),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'MEMORY_BUDGET_EXCEEDED'
  );
});

test('MemoryBudgetGuard fails closed on oversized payload', () => {
  const guard = new MemoryBudgetGuard({
    maxRssBytes: 1024 * 1024,
    maxPayloadBytes: 8,
    readMemory: () => ({ rss: 1024, heapUsed: 512 }),
  });
  assert.throws(
    () => guard.assertPayloadSize('123456789', 'big_payload'),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'PAYLOAD_LIMIT_EXCEEDED'
  );
});
