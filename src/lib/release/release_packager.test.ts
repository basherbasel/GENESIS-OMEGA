/**
 * Unit tests for the Client Release Packager (quality layer 2 of 4).
 *
 * Focus: the fail-closed release gate and the human sign-off that must never
 * label a pack "ready for delivery" over a failure or a critical warning.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildReleasePack,
  isDeliverable,
  recordSignOff,
  releasePackToJson,
  releasePackToMarkdown,
  ReleasePackError,
  REQUIRED_GATE_IDS,
  type GateResult,
  type ReleasePackInput,
} from './release_packager';

const AT = '2026-12-19T10:00:00.000Z';

function gate(id: string, status: GateResult['status'], overrides: Partial<GateResult> = {}): GateResult {
  return {
    id,
    labelAr: `فحص ${id}`,
    labelEn: `Check ${id}`,
    status,
    required: (REQUIRED_GATE_IDS as readonly string[]).includes(id),
    detail: `${id} ran on the real OS`,
    at: AT,
    ...overrides,
  };
}

function greenGates(): GateResult[] {
  return REQUIRED_GATE_IDS.map((id) => gate(id, 'passed'));
}

function baseInput(overrides: Partial<ReleasePackInput> = {}): ReleasePackInput {
  return {
    projectTitle: 'Warehouse Portal',
    clientName: 'Northwind Trading',
    version: '1.0.0',
    commit: '346cf00',
    gates: greenGates(),
    testReport: { total: 120, passed: 120, failed: 0, skipped: 0, source: 'npm test (node:test)' },
    changelog: ['Initial delivery of the warehouse portal', 'Added offline stock counting'],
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

function expectReleaseError(code: ReleasePackError['code'], run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof ReleasePackError, `expected ReleasePackError, got ${String(error)}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected ReleasePackError ${code} but nothing was thrown`);
}

test('a fully green pack is deliverable and carries a non-technical summary', () => {
  const pack = buildReleasePack(baseInput());
  assert.equal(pack.contract, 'genesis-omega/release-pack/v1');
  assert.equal(pack.gateReport.readyForDelivery, true);
  assert.deepEqual(pack.gateReport.blockers, []);
  assert.ok(pack.gateReport.passedGateIds.length >= REQUIRED_GATE_IDS.length);

  assert.ok(pack.executiveSummaryEn.includes('120 of 120'));
  assert.ok(pack.executiveSummaryEn.includes('ready for delivery'));
  assert.ok(pack.executiveSummaryAr.includes('جاهزة للتسليم'));
  // The summary must read as prose for a client, not as a raw gate dump.
  assert.ok(!pack.executiveSummaryEn.includes('GATE_'));

  assert.equal(isDeliverable(pack), false, 'no sign-off yet means not deliverable');
});

test('a failed required gate blocks delivery and blocks an approval sign-off', () => {
  const gates = greenGates().map((item) => (item.id === 'build' ? gate('build', 'failed', { detail: 'tsc exited 1' }) : item));
  const pack = buildReleasePack(baseInput({ gates }));

  assert.equal(pack.gateReport.readyForDelivery, false);
  assert.ok(pack.gateReport.blockers.includes('GATE_FAILED:build'));

  expectReleaseError('SIGNOFF_BLOCKED', () => recordSignOff(pack, { decision: 'approved', approvedBy: 'Bashar' }));
  assert.equal(isDeliverable(pack), false);

  const rejected = recordSignOff(pack, { decision: 'rejected', approvedBy: 'Bashar', comment: 'build is red' });
  assert.equal(rejected.signOff?.decision, 'rejected');
  assert.equal(isDeliverable(rejected), false);
});

test('missing, skipped and warning required gates all fail closed', () => {
  const missing = buildReleasePack(baseInput({ gates: [gate('unit_tests', 'passed')] }));
  for (const id of ['build', 'secret_scan', 'sandbox_isolation']) {
    assert.ok(missing.gateReport.blockers.includes(`MISSING_REQUIRED_GATE:${id}`), `expected missing ${id}`);
  }
  assert.equal(missing.gateReport.readyForDelivery, false);

  const skipped = buildReleasePack(
    baseInput({ gates: greenGates().map((item) => (item.id === 'sandbox_isolation' ? gate('sandbox_isolation', 'skipped') : item)) }),
  );
  assert.ok(skipped.gateReport.blockers.includes('GATE_SKIPPED:sandbox_isolation'));

  const warned = buildReleasePack(
    baseInput({ gates: greenGates().map((item) => (item.id === 'secret_scan' ? gate('secret_scan', 'warning', { detail: 'test fixture key' }) : item)) }),
  );
  assert.ok(warned.gateReport.blockers.includes('CRITICAL_GATE_WARNING:secret_scan'));
  assert.equal(warned.gateReport.readyForDelivery, false);
});

test('an optional gate warning is reported without blocking delivery', () => {
  const pack = buildReleasePack(baseInput({ gates: [...greenGates(), gate('e2e', 'warning', { required: false, detail: 'flaky video test' })] }));
  assert.equal(pack.gateReport.readyForDelivery, true);
  assert.ok(pack.gateReport.warnings.some((item) => item.startsWith('GATE_WARNING:e2e')));
});

test('test counts must be consistent, non-zero and green', () => {
  expectReleaseError('INVALID_INPUT', () =>
    buildReleasePack(baseInput({ testReport: { total: 10, passed: 8, failed: 1, skipped: 0, source: 'npm test' } })),
  );
  expectReleaseError('INVALID_INPUT', () =>
    buildReleasePack(baseInput({ testReport: { total: -1, passed: 0, failed: 0, skipped: 0, source: 'npm test' } })),
  );
  expectReleaseError('INVALID_INPUT', () =>
    buildReleasePack(baseInput({ testReport: { total: 0, passed: 0, failed: 0, skipped: 0, source: '   ' } })),
  );

  const zero = buildReleasePack(
    baseInput({ testReport: { total: 0, passed: 0, failed: 0, skipped: 0, source: 'not run' } }),
  );
  assert.ok(zero.gateReport.blockers.includes('NO_TESTS_RECORDED'));

  const failing = buildReleasePack(
    baseInput({ testReport: { total: 10, passed: 9, failed: 1, skipped: 0, source: 'npm test' } }),
  );
  assert.ok(failing.gateReport.blockers.includes('TESTS_FAILED:1'));
  assert.equal(failing.gateReport.readyForDelivery, false);
});

test('an unverified rollback plan and a critical risk both block delivery', () => {
  const unverified = buildReleasePack(
    baseInput({ rollback: { ...baseInput().rollback, verified: false } }),
  );
  assert.ok(unverified.gateReport.blockers.includes('ROLLBACK_UNVERIFIED'));

  const risky = buildReleasePack(
    baseInput({
      risks: [
        ...baseInput().risks,
        {
          id: 'R-CRIT',
          severity: 'critical',
          titleAr: 'فقدان بيانات',
          titleEn: 'Data loss',
          mitigationAr: 'نسخ احتياطي',
          mitigationEn: 'Backup',
        },
      ],
    }),
  );
  assert.ok(risky.gateReport.blockers.includes('CRITICAL_RISK:R-CRIT'));
  expectReleaseError('SIGNOFF_BLOCKED', () => recordSignOff(risky, { decision: 'approved', approvedBy: 'QA' }));

  const high = buildReleasePack(
    baseInput({
      risks: [
        {
          id: 'R-HIGH',
          severity: 'high',
          titleAr: 'تحذير',
          titleEn: 'Warning',
          mitigationAr: 'تخفيف',
          mitigationEn: 'Mitigated',
        },
      ],
    }),
  );
  assert.equal(high.gateReport.readyForDelivery, true);
  assert.ok(high.gateReport.warnings.some((item) => item.startsWith('RISK_HIGH:R-HIGH')));
});

test('a human approval on a green pack makes it deliverable, once only', () => {
  const pack = buildReleasePack(baseInput());
  const approved = recordSignOff(pack, {
    decision: 'approved',
    approvedBy: 'Bashar',
    role: 'delivery owner',
    comment: 'Reviewed the report and the rollback drill',
    at: AT,
  });

  assert.equal(approved.signOff?.decision, 'approved');
  assert.equal(isDeliverable(approved), true);
  expectReleaseError('ALREADY_SIGNED', () => recordSignOff(approved, { decision: 'rejected', approvedBy: 'Other' }));
});

test('structurally invalid packs are rejected outright', () => {
  expectReleaseError('INVALID_INPUT', () => buildReleasePack(baseInput({ commit: 'not-a-sha' })));
  expectReleaseError('INVALID_INPUT', () => buildReleasePack(baseInput({ changelog: [] })));
  expectReleaseError('INVALID_INPUT', () => buildReleasePack(baseInput({ runSteps: { ar: ['a'], en: ['a', 'b'] } })));
  expectReleaseError('INVALID_INPUT', () => buildReleasePack(baseInput({ gates: [] })));
  expectReleaseError('INVALID_INPUT', () =>
    buildReleasePack(
      baseInput({ gates: [...greenGates(), gate('unit_tests', 'passed')] }),
    ),
  );
  expectReleaseError('INVALID_INPUT', () =>
    buildReleasePack(
      baseInput({ rollback: { ...baseInput().rollback, stepsAr: ['a'], stepsEn: ['a', 'b'] } }),
    ),
  );
});

test('JSON and Markdown exports describe the full handover', () => {
  const pack = buildReleasePack(baseInput());
  const signed = recordSignOff(pack, { decision: 'approved', approvedBy: 'Bashar', at: AT });

  const parsed = JSON.parse(releasePackToJson(signed)) as typeof signed;
  assert.equal(parsed.id, signed.id);
  assert.equal(parsed.signOff?.approvedBy, 'Bashar');
  assert.equal(parsed.gateReport.readyForDelivery, true);

  const markdown = releasePackToMarkdown(signed);
  for (const section of [
    '## 1. Executive Summary (non-technical)',
    '## 2. Verification Report',
    '## 3. Changelog',
    '## 4. Local Run Steps',
    '## 5. Rollback Plan',
    '## 6. Risk Register',
    '## 7. Human Acceptance (Sign-off)',
  ]) {
    assert.ok(markdown.includes(section), `missing section ${section}`);
  }
  assert.ok(markdown.includes('approved by Bashar'));
  assert.ok(markdown.includes('Restore the backup snapshot'));
});
