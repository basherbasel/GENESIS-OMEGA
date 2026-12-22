/**
 * Unit tests for the CI closure rules (operations layer 4 of 4).
 *
 * Focus: `verify-macos-sandbox` on/after commit `346cf00` and the machine
 * check that the remaining read gap stays documented in
 * `docs/sandbox-threat-model.md`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ciClosureToMarkdown,
  CI_BASELINE_COMMIT,
  evaluateCiClosure,
  READ_GAP_MARKER,
  type CiClosureInput,
  type CiRunRecord,
} from './ci_closure';

const HISTORY = ['2737dd7', '31aa91d', '346cf00', 'aaa1111', 'bbb2222'];

function documentedThreatModel(): string {
  return [
    '# نموذج تهديد العزل',
    '',
    '## فجوة القراءة المتبقية (Read Gap)',
    READ_GAP_MARKER,
    'موثّقة منذ التزام 346cf00 ولم تُغلَق بعد.',
    '',
  ].join('\n');
}

function baseInput(overrides: Partial<CiClosureInput> = {}): CiClosureInput {
  const runs: CiRunRecord[] = [
    { job: 'verify', commit: 'bbb2222', conclusion: 'success', runId: '9001' },
    { job: 'verify-macos-sandbox', commit: 'bbb2222', conclusion: 'success', runId: '9002' },
  ];
  return {
    commitHistory: HISTORY,
    runs,
    threatModelDoc: documentedThreatModel(),
    ...overrides,
  };
}

test('the loop closes only with green runs for both jobs at or after 346cf00', () => {
  const report = evaluateCiClosure(baseInput());
  assert.equal(report.closed, true, `expected a closed loop, blockers: ${report.blockers.join(', ')}`);
  assert.deepEqual(report.blockers, []);
  assert.equal(report.baselineCommit, CI_BASELINE_COMMIT);
  assert.equal(report.baselineIndex, 2);
  assert.equal(report.greenCommits.verify, 'bbb2222');
  assert.equal(report.greenCommits['verify-macos-sandbox'], 'bbb2222');
  assert.equal(report.readGapDocumented, true);
  assert.ok(report.satisfied.includes('green_verify-macos-sandbox:bbb2222'));
});

test('a pre-hardening green run does not close the loop', () => {
  const report = evaluateCiClosure(
    baseInput({
      runs: [
        { job: 'verify', commit: '2737dd7', conclusion: 'success' },
        { job: 'verify-macos-sandbox', commit: '2737dd7', conclusion: 'success' },
      ],
    }),
  );
  assert.equal(report.closed, false);
  assert.ok(report.blockers.includes('NO_RUNS_SINCE_BASELINE:verify@or-after-346cf00'));
  assert.ok(report.blockers.includes('NO_RUNS_SINCE_BASELINE:verify-macos-sandbox@or-after-346cf00'));
});

test('a newer failing run re-opens the loop while an older one is superseded', () => {
  const newerFailure = evaluateCiClosure(
    baseInput({
      runs: [
        { job: 'verify', commit: 'aaa1111', conclusion: 'success' },
        { job: 'verify', commit: 'bbb2222', conclusion: 'failure' },
        { job: 'verify-macos-sandbox', commit: 'bbb2222', conclusion: 'success' },
      ],
    }),
  );
  assert.equal(newerFailure.closed, false);
  assert.ok(newerFailure.blockers.some((item) => item.startsWith('LATEST_RUN_NOT_GREEN:verify@bbb2222')));

  const olderFailure = evaluateCiClosure(
    baseInput({
      runs: [
        { job: 'verify', commit: 'aaa1111', conclusion: 'failure' },
        { job: 'verify', commit: 'bbb2222', conclusion: 'success' },
        { job: 'verify-macos-sandbox', commit: 'bbb2222', conclusion: 'success' },
      ],
    }),
  );
  assert.equal(olderFailure.closed, true, 'a later green run supersedes an earlier failure');
});

test('unknown jobs, missing runs and unknown commits fail closed', () => {
  const noRuns = evaluateCiClosure(baseInput({ runs: [] }));
  assert.ok(noRuns.blockers.includes('NO_RUNS_SINCE_BASELINE:verify@or-after-346cf00'));

  const badJob = evaluateCiClosure(
    baseInput({
      runs: [
        { job: 'verify' as 'verify-macos-sandbox', commit: 'bbb2222', conclusion: 'success' },
        { job: 'verify', commit: 'bbb2222', conclusion: 'success' },
      ],
    }),
  );
  assert.ok(badJob.blockers.some((item) => item.startsWith('NO_RUNS_SINCE_BASELINE:verify-macos-sandbox')));

  const orphanRun = evaluateCiClosure(
    baseInput({
      runs: [
        { job: 'verify', commit: 'fff9999', conclusion: 'success' },
        { job: 'verify-macos-sandbox', commit: 'bbb2222', conclusion: 'success' },
      ],
    }),
  );
  assert.ok(orphanRun.blockers.some((item) => item.startsWith('RUN_COMMIT_NOT_IN_HISTORY:verify@fff9999')));
  assert.ok(orphanRun.blockers.some((item) => item.startsWith('NO_RUNS_SINCE_BASELINE:verify@or-after-346cf00')));

  const noBaseline = evaluateCiClosure(baseInput({ commitHistory: ['aaa1111', 'bbb2222'] }));
  assert.ok(noBaseline.blockers.some((item) => item.startsWith('BASELINE_NOT_IN_HISTORY:')));
});

test('the read gap must be documented under the marker and reference the baseline', () => {
  const missingMarker = evaluateCiClosure(baseInput({ threatModelDoc: '# Threat model\nno anchor here' }));
  assert.equal(missingMarker.readGapDocumented, false);
  assert.ok(missingMarker.blockers.includes('READ_GAP_NOT_DOCUMENTED'));

  const missingBaseline = evaluateCiClosure(
    baseInput({ threatModelDoc: `# Threat model\n${READ_GAP_MARKER}\nno commit mentioned` }),
  );
  assert.equal(missingBaseline.readGapDocumented, false);
  assert.ok(missingBaseline.blockers.includes('BASELINE_NOT_REFERENCED_IN_THREAT_MODEL'));

  const emptyDoc = evaluateCiClosure(baseInput({ threatModelDoc: '' }));
  assert.ok(emptyDoc.blockers.includes('READ_GAP_NOT_DOCUMENTED'));
});

test('the checklist renders the current state for operators', () => {
  const open = ciClosureToMarkdown(evaluateCiClosure(baseInput({ runs: [] })));
  assert.ok(open.includes('Status: **OPEN**'));
  assert.ok(open.includes('❌ NO_RUNS_SINCE_BASELINE:verify@or-after-346cf00'));
  assert.ok(open.includes(READ_GAP_MARKER));

  const closed = ciClosureToMarkdown(evaluateCiClosure(baseInput()));
  assert.ok(closed.includes('Status: **CLOSED**'));
  assert.ok(closed.includes('✅ green_verify-macos-sandbox:bbb2222'));
  assert.ok(closed.includes('- ✅ none'));
});
