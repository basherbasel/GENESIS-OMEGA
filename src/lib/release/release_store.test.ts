/**
 * Tests for Layer 2 persistence (release packs + QA sign-off on disk).
 *
 * A stored pack must be exactly what `buildReleasePack` + `recordSignOff`
 * would produce from its recorded evidence, so a flipped "ready for delivery"
 * badge, an edited summary or a hand-injected approval over a red gate all
 * fail closed as `CORRUPT_STORE` instead of reaching a client.
 *
 * All files live in a throwaway directory under the OS temp dir.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { AgencyStoreError } from '../agency_store';
import { createReleaseStore, RELEASE_STORE_FILE } from './release_store';
import {
  buildReleasePack,
  isDeliverable,
  recordSignOff,
  RELEASE_PACK_CONTRACT,
  REQUIRED_GATE_IDS,
  type GateResult,
  type ReleasePackInput,
} from './release_packager';

const AT = '2026-12-19T10:00:00.000Z';

function gate(id: string, status: GateResult['status']): GateResult {
  return {
    id,
    labelAr: `فحص ${id}`,
    labelEn: `Check ${id}`,
    status,
    required: (REQUIRED_GATE_IDS as readonly string[]).includes(id),
    detail: `${id} ran on the real OS`,
    at: AT,
  };
}

function baseInput(overrides: Partial<ReleasePackInput> = {}): ReleasePackInput {
  return {
    projectTitle: 'Harbour Console',
    clientName: 'Harbour Logistics',
    version: '1.0.0',
    commit: '346cf00',
    gates: REQUIRED_GATE_IDS.map((id) => gate(id, 'passed')),
    testReport: { total: 120, passed: 120, failed: 0, skipped: 0, source: 'npm test (node:test)' },
    changelog: ['Initial delivery of the harbour console'],
    runSteps: {
      ar: ['ثبّت الاعتماديات', 'شغّل الخادم محلياً'],
      en: ['Install dependencies', 'Start the local server'],
    },
    rollback: {
      strategyAr: 'العودة إلى الالتزام السابق عبر نسخة احتياطية',
      strategyEn: 'Restore the previous commit from the backup snapshot',
      stepsAr: ['أوقف الخادم', 'استعد النسخة الاحتياطية'],
      stepsEn: ['Stop the server', 'Restore the backup snapshot'],
      snapshotRef: 'backup-2026-12-18',
      verified: true,
    },
    risks: [
      {
        id: 'R-1',
        severity: 'medium',
        titleAr: 'تعارضات تزامن نادرة',
        titleEn: 'Rare sync conflicts',
        mitigationAr: 'حل تعارضات حتمي مع اختبارات',
        mitigationEn: 'Deterministic conflict resolution covered by tests',
      },
    ],
    limitations: ['Runs on Windows without file-level sandboxing'],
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

function writeDocument(filePath: string, records: unknown[]): void {
  fs.writeFileSync(
    filePath,
    `${JSON.stringify({ contract: RELEASE_PACK_CONTRACT, records }, null, 2)}\n`,
    'utf8',
  );
}

describe('release store', () => {
  let dir: string;
  let filePath: string;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genesis-omega-release-store-'));
    filePath = path.join(dir, RELEASE_STORE_FILE);
  });

  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function openStore() {
    return createReleaseStore(filePath);
  }

  test('an unsigned pack round-trips and survives a restart', () => {
    const pack = buildReleasePack(baseInput());
    openStore().append(pack);

    const loaded = openStore().load();
    assert.equal(loaded.length, 1);
    assert.deepEqual(loaded[0], pack);
    assert.equal(isDeliverable(loaded[0]), false, 'no sign-off means not deliverable');
    assert.equal(fs.existsSync(`${filePath}.tmp`), false);
  });

  test('a signed pack keeps its sign-off across a restart', () => {
    const pack = recordSignOff(buildReleasePack(baseInput({ commit: 'deadbee' })), {
      decision: 'approved',
      approvedBy: 'Bashar',
      role: 'QA lead',
      comment: 'all gates green on the real OS',
    });
    assert.equal(isDeliverable(pack), true);

    openStore().append(pack);
    const loaded = openStore().load();
    assert.equal(loaded.length, 2);
    const signed = loaded.find((item) => item.id === pack.id);
    assert.ok(signed, 'the signed pack must be stored');
    assert.deepEqual(signed.signOff, pack.signOff);
    assert.equal(isDeliverable(signed), true);
  });

  test('the pack id is content-derived, so the same project/version/commit is a duplicate', () => {
    const store = openStore();
    expectStoreError('DUPLICATE_ID', () => store.append(buildReleasePack(baseInput())));
    // A different commit is a different pack.
    store.append(buildReleasePack(baseInput({ commit: 'a1b2c3d' })));
    assert.equal(store.load().length, 3);
  });

  test('tampered gate evidence, summary or sign-off fails closed as CORRUPT_STORE', () => {
    const green = buildReleasePack(baseInput({ projectTitle: 'Tamper Probe' }));
    const red = buildReleasePack(
      baseInput({
        projectTitle: 'Red Gate Probe',
        gates: REQUIRED_GATE_IDS.map((id) => (id === 'build' ? gate('build', 'failed') : gate(id, 'passed'))),
      }),
    );
    assert.equal(red.gateReport.readyForDelivery, false);

    const tamperedFile = path.join(dir, 'tampered.json');
    const expectRejected = (records: unknown[]): void => {
      writeDocument(tamperedFile, records);
      expectStoreError('CORRUPT_STORE', () => createReleaseStore(tamperedFile).load());
      fs.rmSync(tamperedFile, { force: true });
    };

    // 1. A flipped "ready for delivery" badge no longer matches the evidence.
    const flipped = JSON.parse(JSON.stringify(green)) as Record<string, unknown>;
    (flipped.gateReport as Record<string, unknown>).readyForDelivery = false;
    expectRejected([flipped]);

    // 2. An edited executive summary is not the one the evidence produces.
    const editedSummary = JSON.parse(JSON.stringify(green)) as Record<string, unknown>;
    editedSummary.executiveSummaryEn = `${String(editedSummary.executiveSummaryEn)} Call now!`;
    expectRejected([editedSummary]);

    // 3. A raised test count contradicts the recorded report totals.
    const inflated = JSON.parse(JSON.stringify(green)) as Record<string, unknown>;
    (inflated.testReport as Record<string, unknown>).passed = 999;
    expectRejected([inflated]);

    // 4. A hand-injected approval over a red gate is rejected outright.
    const smuggledApproval = JSON.parse(JSON.stringify(red)) as Record<string, unknown>;
    smuggledApproval.signOff = {
      decision: 'approved',
      approvedBy: 'Anyone',
      role: 'Ops',
      comment: 'looks fine',
      at: AT,
    };
    expectRejected([smuggledApproval]);

    // 5. A missing sign-off field is not silently treated as unsigned.
    const droppedSignOff = JSON.parse(JSON.stringify(green)) as Record<string, unknown>;
    delete droppedSignOff.signOff;
    expectRejected([droppedSignOff]);
  });

  test('a document with a foreign contract is reported as corruption', () => {
    const foreignFile = path.join(dir, 'foreign.json');
    fs.writeFileSync(
      foreignFile,
      `${JSON.stringify({ contract: 'other/release/v1', records: [] }, null, 2)}\n`,
      'utf8',
    );
    expectStoreError('CORRUPT_STORE', () => createReleaseStore(foreignFile).load());
    fs.rmSync(foreignFile, { force: true });
  });
});
