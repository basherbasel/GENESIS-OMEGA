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

test('MemoryBudgetGuard defaults to strict 2 GiB RSS, 512 KiB payload and 1 MiB context ceilings', () => {
  const guard = new MemoryBudgetGuard({ readMemory: () => ({ rss: 1, heapUsed: 1 }) });
  assert.equal(guard.maxRssBytes, 2 * 1024 * 1024 * 1024);
  assert.equal(guard.maxPayloadBytes, 512 * 1024);
  assert.equal(guard.maxContextBytes, 1024 * 1024);
});

test('MemoryBudgetGuard rejects invalid budget configuration', () => {
  assert.throws(
    () => new MemoryBudgetGuard({ maxContextBytes: 0 }),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'INVALID_BUDGET_CONFIG'
  );
  assert.throws(
    () => new MemoryBudgetGuard({ maxRssBytes: Number.NaN }),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'INVALID_BUDGET_CONFIG'
  );
});

test('MemoryBudgetGuard fails closed when memory reading is non-finite', () => {
  const guard = new MemoryBudgetGuard({
    maxRssBytes: 1024,
    readMemory: () => ({ rss: Number.NaN, heapUsed: 512 }),
  });
  assert.throws(
    () => guard.assertWithinBudget('bad_reading'),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'MEMORY_BUDGET_EXCEEDED'
  );
});

test('MemoryBudgetGuard bounds context slices without concatenation', () => {
  const guard = new MemoryBudgetGuard({
    maxRssBytes: 1024 * 1024,
    maxPayloadBytes: 16,
    maxContextBytes: 24,
    readMemory: () => ({ rss: 1024, heapUsed: 512 }),
  });
  const ok = guard.assertContextSlices(
    [
      { label: 'a', content: '12345678' },
      { label: 'b', content: 'éééééééé' },
    ],
    'bounded_ctx'
  );
  assert.equal(ok.totalBytes, 24);
  assert.equal(ok.sliceCount, 2);

  assert.throws(
    () => guard.assertContextSlices([{ label: 'big', content: 'x'.repeat(17) }], 'ctx'),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'PAYLOAD_LIMIT_EXCEEDED'
  );
  assert.throws(
    () =>
      guard.assertContextSlices(
        [
          { label: 'a', content: 'x'.repeat(13) },
          { label: 'b', content: 'y'.repeat(12) },
        ],
        'ctx'
      ),
    (err: unknown) => err instanceof MemoryBudgetError && err.code === 'CONTEXT_LIMIT_EXCEEDED'
  );
});
