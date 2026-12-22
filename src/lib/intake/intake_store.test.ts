/**
 * Tests for Layer 1 persistence (intake/scoping records on disk).
 *
 * The point of these tests is that an intake record is *derived*: whatever the
 * store reads back must be exactly what `runIntake` produces from the recorded
 * inputs. A tampered price, scope line or timestamp therefore fails closed as
 * `CORRUPT_STORE` instead of being served to the operator.
 *
 * All files live in a throwaway directory under the OS temp dir.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { AgencyStoreError } from '../agency_store';
import { createIntakeStore, INTAKE_STORE_FILE } from './intake_store';
import { INTAKE_CONTRACT, runIntake, type IntakeRequest, type IntakeResult } from './intake_engine';

function baseRequest(overrides: Partial<IntakeRequest> = {}): IntakeRequest {
  return {
    clientName: 'Harbour Logistics',
    projectTitle: 'Cold-chain temperature monitoring console',
    rawBrief:
      'We need a monitoring console for cold-chain warehouses: sensors report temperature every ' +
      'minute, alerts fire when a reading leaves the safe band, operators acknowledge alerts with ' +
      'an audit trail, and managers export a weekly report. Data lives in SQLite with parameterized ' +
      'queries and every route is explicitly validated before use.',
    blueprintId: 'web-saas-rbac',
    currency: 'USD',
    urgency: 'standard',
    // Client-declared lines: they are recovered as inputs on read, which is
    // exactly what the tamper test below relies on.
    inScope: ['Sensor gateway CSV import'],
    outOfScope: ['Payment gateway integration'],
    ...overrides,
  };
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

describe('intake store', () => {
  let dir: string;
  let filePath: string;
  let result: IntakeResult;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genesis-omega-intake-store-'));
    filePath = path.join(dir, INTAKE_STORE_FILE);
    result = runIntake(baseRequest());
  });

  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function openStore() {
    return createIntakeStore(filePath);
  }

  test('a stored intake round-trips byte-for-byte and survives a restart', () => {
    const store = openStore();
    store.append(result);

    const restarted = openStore();
    const loaded = restarted.load();
    assert.equal(loaded.length, 1);
    assert.deepEqual(loaded[0], result);
    // The wall-clock stamps are carried over, not regenerated on read.
    assert.equal(loaded[0].createdAt, result.createdAt);
    assert.equal(loaded[0].proposal.generatedAt, result.proposal.generatedAt);
    assert.equal(fs.existsSync(`${filePath}.tmp`), false);
  });

  test('the intake id is content-derived, so re-submitting the same request is a duplicate', () => {
    const store = openStore();
    expectStoreError('DUPLICATE_ID', () => store.append(runIntake(baseRequest())));
    // A different brief produces a different record and is accepted.
    store.append(runIntake(baseRequest({ projectTitle: 'Fleet fuel card reconciliation portal' })));
    assert.equal(store.load().length, 2);
  });

  test('a tampered derived field fails closed as CORRUPT_STORE', () => {
    const tamperedFile = path.join(dir, 'tampered.json');
    const write = (mutate: (record: Record<string, unknown>) => void): void => {
      const copy = JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
      mutate(copy);
      fs.writeFileSync(
        tamperedFile,
        `${JSON.stringify({ contract: INTAKE_CONTRACT, records: [copy] }, null, 2)}\n`,
        'utf8',
      );
      const store = createIntakeStore(tamperedFile);
      expectStoreError('CORRUPT_STORE', () => store.load());
      fs.rmSync(tamperedFile, { force: true });
    };

    // 1. A raised price no longer reproduces from the recorded inputs.
    write((record) => {
      const proposal = record.proposal as Record<string, unknown>;
      const pricing = proposal.pricing as Record<string, unknown>;
      pricing.total = Number(pricing.total) + 1;
    });

    // 2. A client-declared exclusion whose bilingual labels no longer match is
    //    not recoverable as an input, so the record stops reproducing.
    write((record) => {
      const scope = record.scope as Record<string, unknown>;
      const outOfScope = scope.outOfScope as Record<string, unknown>[];
      const clientLine = outOfScope.find(
        (item) => typeof item.labelAr === 'string' && item.labelAr === item.labelEn,
      );
      assert.ok(clientLine, 'the fixture brief must produce a client-recoverable exclusion');
      clientLine.labelAr = 'T9.99';
    });

    // 3. A missing wall-clock stamp cannot be re-derived and is rejected.
    write((record) => {
      delete record.createdAt;
    });

    // 4. An unknown blueprint id in the record no longer reproduces it.
    write((record) => {
      record.blueprintId = 'not-a-blueprint';
    });
  });

  test('a document with a foreign contract is reported as corruption', () => {
    const foreignFile = path.join(dir, 'foreign.json');
    fs.writeFileSync(
      foreignFile,
      `${JSON.stringify({ contract: 'other/intake/v1', records: [] }, null, 2)}\n`,
      'utf8',
    );
    expectStoreError('CORRUPT_STORE', () => createIntakeStore(foreignFile).load());
    fs.rmSync(foreignFile, { force: true });
  });
});
