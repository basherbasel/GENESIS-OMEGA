/**
 * Tests for Layer 4 persistence (support tickets + SLA clocks on disk).
 *
 * A ticket carries a real commitment to the client, so the store must keep it
 * across restarts and refuse anything that shortens the SLA, invents a state
 * or closes a ticket without a resolution.
 *
 * All files live in a throwaway directory under the OS temp dir.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { AgencyStoreError } from '../agency_store';
import { createSupportStore, SUPPORT_STORE_FILE } from './support_store';
import {
  openSupportTicket,
  SUPPORT_CONTRACT,
  SUPPORT_SLA_HOURS,
  SupportError,
  transitionSupportTicket,
  type SupportTicket,
} from './support_desk';

const OPENED_AT = '2026-12-19T09:00:00.000Z';

function open(overrides: Partial<Parameters<typeof openSupportTicket>[0]> = {}): SupportTicket {
  return openSupportTicket({
    ticketNumber: 1,
    projectId: 'prj-0001',
    releasedVersion: '1.0.0',
    deliveredCommit: '346cf00',
    severity: 'sev1',
    description: 'The delivered portal returns a 500 when exporting stock movements to CSV.',
    openedAt: OPENED_AT,
    ...overrides,
  });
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

function writeDocument(filePath: string, contract: string, records: unknown[]): void {
  fs.writeFileSync(filePath, `${JSON.stringify({ contract, records }, null, 2)}\n`, 'utf8');
}

describe('support store', () => {
  let dir: string;
  let filePath: string;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genesis-omega-support-store-'));
    filePath = path.join(dir, SUPPORT_STORE_FILE);
  });

  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function openStore() {
    return createSupportStore(filePath);
  }

  test('an opened ticket round-trips with its SLA clock intact across a restart', () => {
    const ticket = open();
    assert.equal(ticket.slaDueAt, new Date(Date.parse(OPENED_AT) + SUPPORT_SLA_HOURS.sev1 * 3_600_000).toISOString());

    openStore().append(ticket);
    const loaded = openStore().load();
    assert.equal(loaded.length, 1);
    assert.deepEqual(loaded[0], ticket);
    assert.equal(fs.existsSync(`${filePath}.tmp`), false);
  });

  test('a lifecycle transition is persisted and read back with its events', () => {
    const store = openStore();
    const ticket = store.load()[0];
    const investigating = transitionSupportTicket(ticket, 'investigating', {
      at: '2026-12-19T09:30:00.000Z',
      note: 'Reproduced on the delivered build; tracing the CSV export.',
    });
    store.put(investigating);

    const loaded = openStore().load();
    assert.equal(loaded[0].status, 'investigating');
    assert.equal(loaded[0].events.length, 2);
    assert.deepEqual(loaded[0].events[1], investigating.events[1]);
    // The SLA deadline is derived from the original open time and never moves.
    assert.equal(loaded[0].slaDueAt, ticket.slaDueAt);
  });

  test('a closed ticket keeps its resolution across a restart', () => {
    const store = openStore();
    let ticket = store.load()[0];
    ticket = transitionSupportTicket(ticket, 'fixed', {
      at: '2026-12-19T11:00:00.000Z',
      note: 'Patch prepared and verified locally.',
    });
    ticket = transitionSupportTicket(ticket, 'verified', {
      at: '2026-12-19T11:30:00.000Z',
      note: 'Re-tested against 1.0.0.',
    });
    // A verified ticket carries no resolution yet — it must still be storable.
    store.put(ticket);

    ticket = transitionSupportTicket(ticket, 'closed', {
      at: '2026-12-19T12:00:00.000Z',
      note: 'Closed after the client confirmed the fix.',
      resolution: 'Guarded the CSV export against a null stock cursor.',
    });
    store.put(ticket);

    const loaded = openStore().load();
    assert.equal(loaded[0].status, 'closed');
    assert.equal(loaded[0].resolution, 'Guarded the CSV export against a null stock cursor.');
    assert.equal(loaded[0].resolvedAt, '2026-12-19T12:00:00.000Z');
    assert.equal(loaded[0].events.length, 5);
  });

  test('duplicate ids are refused and unknown ids fail closed', () => {
    const store = openStore();
    expectStoreError('DUPLICATE_ID', () => store.append(open()));
    expectStoreError('NOT_FOUND', () => store.remove('sup-9999'));

    store.append(open({ ticketNumber: 2, description: 'Weekly report export drops the last row of data.' }));
    assert.equal(store.load().length, 2);
    store.remove('sup-0002');
    assert.equal(store.load().length, 1);
  });

  test('a shortened SLA, an unknown state or a resolution-less close fails closed', () => {
    const ticket = open({ ticketNumber: 7 });
    const tamperedFile = path.join(dir, 'tampered.json');
    const expectRejected = (records: unknown[]): void => {
      writeDocument(tamperedFile, SUPPORT_CONTRACT, records);
      expectStoreError('CORRUPT_STORE', () => createSupportStore(tamperedFile).load());
      fs.rmSync(tamperedFile, { force: true });
    };

    // 1. A shortened SLA deadline no longer equals openedAt + severity hours.
    const shortened = JSON.parse(JSON.stringify(ticket)) as Record<string, unknown>;
    shortened.slaDueAt = new Date(Date.parse(OPENED_AT) + 3_600_000).toISOString();
    expectRejected([shortened]);

    // 2. An unknown status cannot be reached through a documented transition.
    const unknownStatus = JSON.parse(JSON.stringify(ticket)) as Record<string, unknown>;
    unknownStatus.status = 'archived';
    expectRejected([unknownStatus]);

    // 3. A closed ticket without a resolution is rejected.
    const closed = transitionSupportTicket(ticket, 'rejected', {
      at: '2026-12-19T10:00:00.000Z',
      note: 'Cannot reproduce on the delivered build.',
      resolution: 'Cannot reproduce on 1.0.0; closed with client agreement.',
    });
    const noResolution = JSON.parse(JSON.stringify(closed)) as Record<string, unknown>;
    delete noResolution.resolution;
    delete noResolution.resolvedAt;
    expectRejected([noResolution]);

    // 4. A forged first event that does not open the ticket is rejected.
    const forged = JSON.parse(JSON.stringify(ticket)) as Record<string, unknown>;
    (forged.events as Record<string, unknown>[])[0].to = 'closed';
    expectRejected([forged]);
  });

  test('a document with a foreign contract is reported as corruption', () => {
    const foreignFile = path.join(dir, 'foreign.json');
    writeDocument(foreignFile, 'other/support/v1', []);
    expectStoreError('CORRUPT_STORE', () => createSupportStore(foreignFile).load());
    fs.rmSync(foreignFile, { force: true });
  });

  test('the layer error type stays the one the routes map', () => {
    const error = new SupportError('INVALID_TRANSITION', 'nope');
    assert.equal(error.name, 'SupportError');
    assert.equal(error.code, 'INVALID_TRANSITION');
  });
});
