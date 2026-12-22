/**
 * Unit tests for the pre-delivery readiness gate (operations layer 4 of 4).
 *
 * Focus: fail-closed readiness — a failing core stage, a deselected core stage
 * or a runner that throws all leave the report non-ready.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PRE_DELIVERY_STAGES,
  PreDeliveryError,
  preDeliveryToMarkdown,
  runPreDeliveryCheck,
  type PreDeliveryStage,
  type PreDeliveryStageId,
} from './pre_delivery';

const T0 = '2026-12-19T08:00:00.000Z';

function passingRunner(fail: PreDeliveryStageId[] = []) {
  return (stage: PreDeliveryStage): { ok: boolean; detail: string; exitCode?: number } => ({
    ok: !fail.includes(stage.id),
    detail: fail.includes(stage.id) ? `${stage.id} reported failures` : `${stage.id} passed`,
    exitCode: fail.includes(stage.id) ? 1 : 0,
  });
}

function expectPreDeliveryError(code: PreDeliveryError['code'], run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof PreDeliveryError, `expected PreDeliveryError, got ${String(error)}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected PreDeliveryError ${code} but nothing was thrown`);
}

test('all four core stages green means ready, with real durations and commands', () => {
  const report = runPreDeliveryCheck({ run: passingRunner(), now: () => T0 });
  assert.equal(report.contract, 'genesis-omega/pre-delivery/v1');
  assert.equal(report.ready, true);
  assert.deepEqual(report.blockers, []);
  assert.equal(report.results.length, 4);
  assert.equal(report.startedAt, T0);
  assert.equal(report.finishedAt, T0);

  const ids = report.results.map((result) => result.id);
  assert.deepEqual(ids, PRE_DELIVERY_STAGES.map((stage) => stage.id));
  for (const result of report.results) {
    assert.ok(result.ok);
    assert.ok(result.durationMs >= 0, 'duration must come from the runner');
    assert.ok(result.command[0] === 'npm');
    assert.equal(result.exitCode, 0);
  }
});

test('a failing stage blocks readiness and is named explicitly', () => {
  const report = runPreDeliveryCheck({ run: passingRunner(['build']), now: () => T0 });
  assert.equal(report.ready, false);
  assert.ok(report.blockers.some((item) => item.startsWith('STAGE_FAILED:build:')));
  assert.equal(report.results.find((result) => result.id === 'build')?.ok, false);
  assert.equal(report.results.find((result) => result.id === 'e2e')?.ok, true, 'other stages still run');
});

test('deselecting a core stage fails closed instead of shrinking the gate', () => {
  const report = runPreDeliveryCheck({ run: passingRunner(), now: () => T0 }, { stages: ['check', 'build'] });
  assert.equal(report.ready, false);
  assert.ok(report.blockers.includes('STAGE_NOT_RUN:e2e'));
  assert.ok(report.blockers.includes('STAGE_NOT_RUN:secrets'));
  assert.equal(report.results.length, 2, 'only the selected stages actually ran');
});

test('stage selection is validated fail-closed', () => {
  expectPreDeliveryError('INVALID_STAGE', () =>
    runPreDeliveryCheck({ run: passingRunner() }, { stages: ['nope' as PreDeliveryStageId] }),
  );
  expectPreDeliveryError('INVALID_STAGE', () =>
    runPreDeliveryCheck({ run: passingRunner() }, { stages: ['check', 'check'] }),
  );
  expectPreDeliveryError('INVALID_INPUT', () =>
    runPreDeliveryCheck({} as unknown as Parameters<typeof runPreDeliveryCheck>[0]),
  );
});

test('a runner that throws is recorded as a failed stage, not as a crash', () => {
  const report = runPreDeliveryCheck({
    run: (stage) => {
      if (stage.id === 'e2e') throw new Error('playwright binary missing');
      return { ok: true, detail: `${stage.id} passed`, exitCode: 0 };
    },
    now: () => T0,
  });
  assert.equal(report.ready, false);
  const e2e = report.results.find((result) => result.id === 'e2e');
  assert.equal(e2e?.ok, false);
  assert.ok(e2e?.detail.includes('playwright binary missing'));
});

test('fail-fast stops at the first failing stage', () => {
  const seen: PreDeliveryStageId[] = [];
  const report = runPreDeliveryCheck(
    {
      run: (stage) => {
        seen.push(stage.id);
        return { ok: stage.id !== 'check', detail: `${stage.id} outcome`, exitCode: stage.id === 'check' ? 1 : 0 };
      },
      now: () => T0,
    },
    { failFast: true },
  );
  assert.deepEqual(seen, ['check'], 'nothing runs after the first failure');
  assert.equal(report.results.length, 1);
  assert.equal(report.ready, false);
  assert.ok(report.blockers.includes('STAGE_NOT_RUN:build'));
});

test('the Markdown report shows status, per-stage results and blockers', () => {
  const ready = preDeliveryToMarkdown(runPreDeliveryCheck({ run: passingRunner(), now: () => T0 }));
  assert.ok(ready.includes('Status: **READY FOR DELIVERY**'));
  assert.ok(ready.includes('## Blockers'));
  assert.ok(ready.includes('- ✅ none'));

  const blocked = preDeliveryToMarkdown(
    runPreDeliveryCheck({ run: passingRunner(['secrets']), now: () => T0 }),
  );
  assert.ok(blocked.includes('Status: **NOT READY**'));
  assert.ok(blocked.includes('| secrets | npm run check:secrets | ❌ fail |'));
  assert.ok(blocked.includes('- ❌ STAGE_FAILED:secrets:'));
});
