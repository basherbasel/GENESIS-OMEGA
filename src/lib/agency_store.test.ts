/**
 * Tests for the shared agency collection store (fail-closed persistence).
 *
 * Everything runs against a throwaway directory under the OS temp dir; the
 * repository `data/` folder is never touched and no synthetic record is ever
 * written into the project.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import {
  AgencyStoreError,
  createAgencyCollectionStore,
  type AgencyCollectionStore,
} from './agency_store';

interface SampleRecord {
  id: string;
  value: number;
}

/** Strict parser: only a positive integer `value` is a valid record. */
function parseSample(raw: unknown): SampleRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('record must be an object');
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) throw new Error('id must be a non-empty string');
  if (typeof record.value !== 'number' || !Number.isInteger(record.value) || record.value <= 0) {
    throw new Error('value must be a positive integer');
  }
  return { id: record.id, value: record.value };
}

function expectStoreError(code: string, run: () => unknown): AgencyStoreError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof AgencyStoreError, `expected AgencyStoreError, got ${String(error)}`);
    assert.equal(error.code, code);
    return error;
  }
  throw new Error(`expected ${code} but nothing was thrown`);
}

describe('agency collection store', () => {
  let dir: string;
  let filePath: string;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genesis-omega-store-'));
    filePath = path.join(dir, 'collection.json');
  });

  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function openStore(): AgencyCollectionStore<SampleRecord> {
    return createAgencyCollectionStore({ filePath, contract: 'test/collection/v1', parseRecord: parseSample });
  }

  test('a missing file means an empty collection and is not created on read', () => {
    const store = openStore();
    assert.deepEqual(store.load(), []);
    assert.equal(fs.existsSync(filePath), false);
  });

  test('append persists and a fresh store instance reads the same records back', () => {
    const store = openStore();
    const written = store.append({ id: 'a', value: 1 });
    assert.equal(written.length, 1);

    // A second instance simulates a process restart.
    const restarted = openStore();
    assert.deepEqual(restarted.load(), [{ id: 'a', value: 1 }]);
    // Atomic write leaves no temporary file behind.
    assert.equal(fs.existsSync(`${filePath}.tmp`), false);
  });

  test('append refuses a duplicate id and leaves the document untouched', () => {
    const store = openStore();
    expectStoreError('DUPLICATE_ID', () => store.append({ id: 'a', value: 2 }));
    assert.deepEqual(store.load(), [{ id: 'a', value: 1 }]);
  });

  test('put and remove fail closed on unknown ids', () => {
    const store = openStore();
    expectStoreError('NOT_FOUND', () => store.put({ id: 'missing', value: 1 }));
    expectStoreError('NOT_FOUND', () => store.remove('missing'));

    store.append({ id: 'b', value: 7 });
    assert.deepEqual(store.put({ id: 'b', value: 8 }), [
      { id: 'a', value: 1 },
      { id: 'b', value: 8 },
    ]);
    assert.deepEqual(store.remove('b'), [{ id: 'a', value: 1 }]);
  });

  test('malformed JSON, a foreign contract and a broken record all report CORRUPT_STORE', () => {
    const corruptFile = path.join(dir, 'corrupt.json');
    const open = (): AgencyCollectionStore<SampleRecord> =>
      createAgencyCollectionStore({ filePath: corruptFile, contract: 'test/collection/v1', parseRecord: parseSample });

    fs.writeFileSync(corruptFile, '{ not json', 'utf8');
    expectStoreError('CORRUPT_STORE', () => open().load());

    fs.writeFileSync(corruptFile, JSON.stringify({ contract: 'other/v1', records: [] }), 'utf8');
    expectStoreError('CORRUPT_STORE', () => open().load());

    fs.writeFileSync(corruptFile, JSON.stringify({ contract: 'test/collection/v1', records: [{ id: 'x', value: -1 }] }), 'utf8');
    expectStoreError('CORRUPT_STORE', () => open().load());

    // A document that is not an object at all is also corruption.
    fs.writeFileSync(corruptFile, JSON.stringify([{ id: 'x' }]), 'utf8');
    expectStoreError('CORRUPT_STORE', () => open().load());

    fs.rmSync(corruptFile, { force: true });
  });

  test('a rejected append never writes a partial document', () => {
    const guardedFile = path.join(dir, 'guarded.json');
    const store = createAgencyCollectionStore({
      filePath: guardedFile,
      contract: 'test/collection/v1',
      parseRecord: parseSample,
    });
    store.append({ id: 'ok', value: 3 });

    // The record fails validation at write time; the file must be unchanged.
    expectStoreError('DUPLICATE_ID', () => store.append({ id: 'ok', value: 4 }));
    const onDisk = JSON.parse(fs.readFileSync(guardedFile, 'utf8')) as { records: SampleRecord[] };
    assert.deepEqual(onDisk.records, [{ id: 'ok', value: 3 }]);
    fs.rmSync(guardedFile, { force: true });
  });

  test('invalid store configuration fails closed', () => {
    expectStoreError(
      'INVALID_INPUT',
      () => createAgencyCollectionStore({ filePath: 'relative.json', contract: 'c', parseRecord: parseSample }),
    );
    expectStoreError(
      'INVALID_INPUT',
      () => createAgencyCollectionStore({ filePath, contract: '  ', parseRecord: parseSample }),
    );
  });
});
