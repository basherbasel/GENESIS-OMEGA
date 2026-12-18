import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildBlueprintFileMap,
  materializeBlueprint,
} from '../commercial/blueprint_factory';
import { decomposeCommercialMission } from '../commercial/decomposer';
import { MemoryBudgetError, MemoryBudgetGuard } from '../runtime/memory_guard';
import {
  executeV6Batch,
  executeV6Ticket,
  readWorkspaceFileMap,
  V6PipelineError,
  type V6PipelineEvent,
} from './v6_pipeline';
import {
  parseSafeTestCommand,
  runDeterministicVerification,
  VerificationError,
} from './verification';

function createTempRoot(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 });
}

function createDirLink(target: string, linkPath: string): void {
  fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

function sandboxDirs(): Set<string> {
  return new Set(
    fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('omega-v6-sandbox-')),
  );
}

function assertNoNewSandboxes(before: Set<string>): void {
  const leaked = [...sandboxDirs()].filter((name) => !before.has(name));
  assert.deepEqual(leaked, []);
}

test('executeV6Ticket runs isolated dispatch, real OS tsc + node:test verification, and atomic commit', async () => {
  const root = createTempRoot('omega-v6-test-');
  const workspace = path.join(root, 'saas');
  try {
    materializeBlueprint({
      blueprintId: 'web-saas-rbac',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });

    const baselineFiles = buildBlueprintFileMap('web-saas-rbac', {
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const updatedRbac = `${baselineFiles['src/rbac.ts'].trimEnd()}\n\nexport function listRoles(): readonly Role[] {\n  return ['owner', 'admin', 'billing', 'viewer'];\n}\n`;

    const events: V6PipelineEvent[] = [];
    const audits: Array<{ action: string; target: string; outcome: unknown }> = [];

    const report = await executeV6Ticket({
      blueprintId: 'web-saas-rbac',
      brief: 'Add listRoles helper to TypeScript RBAC module',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added listRoles helper while preserving RBAC matrix.',
            files: [{ path: 'src/rbac.ts', content: updatedRbac }],
            unresolved: [],
          }),
        }),
        onEvent: (event) => events.push(event),
        audit: (entry) => audits.push(entry),
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.accepted, true);
    assert.equal(report.rolledBack, false);
    assert.equal(report.verificationRan, true);
    assert.equal(report.phase, 'accept');
    assert.deepEqual(report.filesWritten, ['src/rbac.ts']);
    assert.equal(report.verification.ran, true);
    assert.equal(report.verification.passed, true);
    assert.ok(report.verification.steps.some((step) => step.id === 'typescript_syntax' && step.passed));
    assert.ok(report.verification.steps.some((step) => step.id === 'typescript_tests' && step.passed));
    assert.equal(report.commit.committed, true);
    assert.equal(report.rollback.performed, false);
    assert.equal(report.rollback.discardedSandbox, true);

    const diskRbac = fs.readFileSync(path.join(workspace, 'src/rbac.ts'), 'utf8');
    assert.ok(diskRbac.includes('export function listRoles()'));

    const phases = events
      .filter((event) => event.type === 'v6.ticket_progress')
      .map((event) => `${event.phase}:${event.status}`);
    assert.ok(phases.includes('routing:completed'));
    assert.ok(phases.includes('local_generation:completed'));
    assert.ok(phases.includes('security_syntax_gates:completed'));
    assert.ok(phases.includes('deterministic_verification:completed'));
    assert.ok(phases.includes('accept:completed'));
    assert.ok(events.some((event) => event.type === 'fleet.stage' && event.status === 'completed'));
    assert.ok(events.some((event) => event.type === 'v6.ticket_complete' && event.passed && event.verificationRan));

    const auditActions = new Set(audits.map((entry) => entry.action));
    assert.ok(auditActions.has('v6.route'));
    assert.ok(auditActions.has('v6.verification'));
    assert.ok(auditActions.has('v6.accept'));
    assert.ok(auditActions.has('v6.ticket_complete'));
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket rolls back atomically on OS verification failure and keeps verificationRan=false', async () => {
  const root = createTempRoot('omega-v6-rollback-');
  const workspace = path.join(root, 'saas');
  try {
    materializeBlueprint({
      blueprintId: 'web-saas-rbac',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const originalRbac = fs.readFileSync(path.join(workspace, 'src/rbac.ts'), 'utf8');
    // Syntactically valid TypeScript that breaks the RBAC unit test (`can` always returns false).
    const brokenRbac = originalRbac.replace(
      'return Boolean(granted && granted.includes(permission));',
      'return false;',
    );
    assert.notEqual(brokenRbac, originalRbac);

    const report = await executeV6Ticket({
      blueprintId: 'web-saas-rbac',
      brief: 'Break RBAC authorization logic to test rollback',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Modified RBAC check.',
            files: [{ path: 'src/rbac.ts', content: brokenRbac }],
            unresolved: [],
          }),
        }),
      },
    });

    assert.equal(report.passed, false);
    assert.equal(report.accepted, false);
    assert.equal(report.rolledBack, true);
    assert.equal(report.verificationRan, false);
    assert.equal(report.phase, 'rollback');
    assert.equal(report.verification.ran, true);
    assert.equal(report.verification.passed, false);
    assert.equal(report.errorCode, 'TEST_FAILED');
    assert.equal(report.rollback.performed, true);
    assert.equal(report.rollback.realWorkspaceUnchanged, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.deepEqual(report.filesWritten, []);

    const diskAfter = fs.readFileSync(path.join(workspace, 'src/rbac.ts'), 'utf8');
    assert.equal(diskAfter, originalRbac);
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket skips OS verification and rolls back when dispatcher fails gate', async () => {
  const root = createTempRoot('omega-v6-gate-fail-');
  const workspace = path.join(root, 'saas');
  try {
    materializeBlueprint({
      blueprintId: 'web-saas-rbac',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const originalRbac = fs.readFileSync(path.join(workspace, 'src/rbac.ts'), 'utf8');

    const report = await executeV6Ticket({
      blueprintId: 'web-saas-rbac',
      brief: 'Attempt unscoped write',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Unscoped write attempt.',
            files: [{ path: 'src/server.ts', content: 'export const x = 1;' }],
            unresolved: [],
          }),
        }),
      },
    });

    assert.equal(report.passed, false);
    assert.equal(report.accepted, false);
    assert.equal(report.rolledBack, true);
    assert.equal(report.verificationRan, false);
    assert.equal(report.verification.ran, false);
    assert.equal(report.errorCode, 'UNSCOPED_FILE');
    assert.equal(fs.readFileSync(path.join(workspace, 'src/rbac.ts'), 'utf8'), originalRbac);
  } finally {
    removeDir(root);
  }
});

test('executeV6Batch executes decomposed plan sequentially and stops on first failure', async () => {
  const root = createTempRoot('omega-v6-batch-');
  const workspace = path.join(root, 'saas');
  try {
    materializeBlueprint({
      blueprintId: 'web-saas-rbac',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const plan = decomposeCommercialMission({
      brief: 'Harden RBAC and database',
      blueprintId: 'web-saas-rbac',
      targetLang: 'en',
    });

    let callCount = 0;
    const partialFailReport = await executeV6Batch({
      blueprintId: 'web-saas-rbac',
      workspaceDir: workspace,
      plan,
      allowedRoots: [root],
      deps: {
        synthesize: async (input) => {
          callCount += 1;
          if (callCount === 1) {
            const pkgPath = path.join(workspace, 'package.json');
            const pkgJson = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
            pkgJson.description = 'Updated by T1.1';
            return {
              text: JSON.stringify({
                architectureSummary: 'Updated package description.',
                files: [{ path: 'package.json', content: JSON.stringify(pkgJson, null, 2) }],
                unresolved: [],
              }),
            };
          }
          // Second ticket fails intentionally with a placeholder stub.
          return {
            text: JSON.stringify({
              architectureSummary: `Stub for ${input.stageIndex}`,
              files: [{ path: 'src/rbac.ts', content: '// TODO: implement later\nexport const x = 1;' }],
              unresolved: [],
            }),
          };
        },
      },
    });

    assert.equal(partialFailReport.passed, false);
    assert.equal(partialFailReport.verificationRan, false);
    assert.equal(partialFailReport.executedTickets, 2);
    assert.equal(partialFailReport.acceptedTickets, 1);
    assert.equal(partialFailReport.rolledBackTickets, 1);
    assert.deepEqual(partialFailReport.filesWritten, ['package.json']);
    const pkgAfter = JSON.parse(fs.readFileSync(path.join(workspace, 'package.json'), 'utf8')) as Record<string, unknown>;
    assert.equal(pkgAfter.description, 'Updated by T1.1');
  } finally {
    removeDir(root);
  }
});

test('v6 pipeline preconditions and verification parser fail closed', async () => {
  const root = createTempRoot('omega-v6-guards-');
  try {
    await assert.rejects(
      executeV6Ticket({ blueprintId: 'web-saas-rbac', ticketId: 'T1.1' }),
      (err: unknown) => err instanceof V6PipelineError && err.code === 'WORKSPACE_REQUIRED',
    );
    await assert.rejects(
      executeV6Ticket({
        blueprintId: 'web-saas-rbac',
        workspaceDir: path.join(root, 'missing'),
        ticketId: 'T1.1',
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof V6PipelineError && err.code === 'WORKSPACE_NOT_FOUND',
    );
    await assert.rejects(
      executeV6Ticket({
        blueprintId: 'web-saas-rbac',
        workspaceDir: 'C:\\Windows\\System32',
        ticketId: 'T1.1',
      }),
      (err: unknown) => (err as { code?: string }).code === 'UNSAFE_PATH',
    );

    assert.throws(
      () => parseSafeTestCommand('node --import tsx --test a.ts; rm -rf /'),
      (err: unknown) => err instanceof VerificationError && err.code === 'TEST_COMMAND_UNSUPPORTED',
    );
    assert.throws(
      () => parseSafeTestCommand('node --import tsx --test $(whoami).ts'),
      (err: unknown) => err instanceof VerificationError && err.code === 'TEST_COMMAND_UNSUPPORTED',
    );

    const ws = path.join(root, 'empty-ws');
    fs.mkdirSync(ws, { recursive: true });
    const badReport = await runDeterministicVerification({
      workspaceDir: ws,
      blueprint: { id: 'custom', testCommand: 'node --import tsx --test missing.ts' },
      targetFiles: [],
    });
    assert.equal(badReport.passed, false);
    assert.equal(badReport.errorCode, 'TEST_FILE_MISSING');
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket runs real Python py_compile + unittest verification and commits atomically', async () => {
  const root = createTempRoot('omega-v6-python-');
  const workspace = path.join(root, 'pos');
  try {
    materializeBlueprint({
      blueprintId: 'desktop-pos-repair-suite',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ShopPOS',
      clientName: 'Acme',
    });
    const originalInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    const updatedInvoices = `${originalInvoices.trimEnd()}\n\ndef currency_label(amount, currency='EGP'):\n    return str(amount) + ' ' + str(currency)\n`;

    const report = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Add currency label helper to invoices module',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added currency_label helper.',
            files: [{ path: 'invoices.py', content: updatedInvoices }],
            unresolved: [],
          }),
        }),
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.accepted, true);
    assert.equal(report.verificationRan, true);
    assert.deepEqual(report.filesWritten, ['invoices.py']);
    assert.deepEqual(report.verification.steps.map((step) => step.id), ['python_syntax', 'python_tests']);
    assert.ok(report.verification.steps.every((step) => step.passed));
    const pythonTests = report.verification.steps.find((step) => step.id === 'python_tests');
    assert.ok(pythonTests && /Ran\s+[1-9]\d*\s+tests?/.test(`${pythonTests.stdout}\n${pythonTests.stderr}`));
    assert.equal(report.commit.committed, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.ok(fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8').includes('def currency_label'));
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket heals a deterministic Python syntax failure, re-verifies and commits the repaired target', async () => {
  const root = createTempRoot('omega-v6-heal-');
  const workspace = path.join(root, 'pos');
  try {
    materializeBlueprint({
      blueprintId: 'desktop-pos-repair-suite',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ShopPOS',
      clientName: 'Acme',
    });
    const originalInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    const brokenInvoices = `${originalInvoices.trimEnd()}\n\ndef currency_label(amount, currency='EGP')\n    return str(amount) + ' ' + str(currency)\n`;
    const audits: Array<{ action: string; outcome: unknown }> = [];
    const events: V6PipelineEvent[] = [];

    const report = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Add currency label helper to invoices module',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added currency_label helper with a syntax defect repaired by deterministic healing.',
            files: [{ path: 'invoices.py', content: brokenInvoices }],
            unresolved: [],
          }),
        }),
        onEvent: (event) => events.push(event),
        audit: (entry) => audits.push({ action: entry.action, outcome: entry.outcome }),
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.accepted, true);
    assert.equal(report.rolledBack, false);
    assert.equal(report.verificationRan, true);
    assert.equal(report.errorCode, undefined);
    assert.deepEqual(report.filesWritten, ['invoices.py']);
    assert.equal(report.verification.passed, true);
    assert.deepEqual(report.verification.steps.map((step) => step.id), ['python_syntax', 'python_tests']);
    assert.ok(report.verification.steps.every((step) => step.passed));
    assert.equal(report.commit.committed, true);
    assert.equal(report.rollback.discardedSandbox, true);

    const verificationAudits = audits.filter((entry) => entry.action === 'v6.verification');
    assert.equal(verificationAudits.length, 2);
    assert.equal((verificationAudits[0].outcome as { passed?: boolean }).passed, false);
    assert.equal((verificationAudits[0].outcome as { errorCode?: string }).errorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal((verificationAudits[1].outcome as { passed?: boolean }).passed, true);

    const healingAudits = audits.filter((entry) => entry.action === 'v6.healing');
    assert.equal(healingAudits.length, 1);
    const healing = healingAudits[0].outcome as {
      status: string;
      originalErrorCode: string;
      healStatus: string;
      attempts: number;
      changedFiles: string[];
      digestChars: number;
      reVerificationRan: boolean;
      reVerificationPassed: boolean;
      attemptEvidence: Array<{
        accepted: boolean;
        patchId: string;
        changedFiles: string[];
        issues: Array<{ kind: string }>;
      }>;
    };
    assert.equal(healing.status, 'accepted');
    assert.equal(healing.originalErrorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal(healing.healStatus, 'improved');
    assert.equal(healing.attempts, 1);
    assert.equal(healing.attemptEvidence.length, 1);
    assert.equal(healing.attemptEvidence[0].accepted, true);
    assert.ok(healing.attemptEvidence[0].patchId.startsWith('py-syntax:invoices.py:'));
    assert.deepEqual(healing.attemptEvidence[0].issues.map((issue) => issue.kind), ['python_syntax']);
    assert.deepEqual(healing.changedFiles, ['invoices.py']);
    assert.equal(healing.reVerificationRan, true);
    assert.equal(healing.reVerificationPassed, true);
    assert.ok(healing.digestChars > 0 && healing.digestChars <= 8_000);

    const phases = events
      .filter((event) => event.type === 'v6.ticket_progress' && event.phase === 'deterministic_verification')
      .map((event) => ('status' in event ? event.status : undefined));
    assert.deepEqual(phases, ['running', 'completed']);
    assert.ok(events.some((event) => event.type === 'v6.ticket_complete' && event.passed && event.verificationRan));

    const diskInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    assert.ok(diskInvoices.includes("def currency_label(amount, currency='EGP'):"));
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket rejects healing outside ticket targets, keeps original error and audits bounded attempt evidence', async () => {
  const root = createTempRoot('omega-v6-heal-scope-');
  const workspace = path.join(root, 'pos');
  try {
    materializeBlueprint({
      blueprintId: 'desktop-pos-repair-suite',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ShopPOS',
      clientName: 'Acme',
    });
    const originalInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    const missingModuleInvoices = `omega_missing_helper = __import__('omega_missing_helper')\n${originalInvoices}`;
    const audits: Array<{ action: string; outcome: unknown }> = [];

    const report = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Attempt dynamic import requiring a new module outside ticket targets',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added a dynamic module import inside invoices.py.',
            files: [{ path: 'invoices.py', content: missingModuleInvoices }],
            unresolved: [],
          }),
        }),
        audit: (entry) => audits.push({ action: entry.action, outcome: entry.outcome }),
      },
    });

    assert.equal(report.passed, false);
    assert.equal(report.accepted, false);
    assert.equal(report.rolledBack, true);
    assert.equal(report.verificationRan, false);
    assert.equal(report.errorCode, 'TEST_FAILED');
    assert.equal(report.verification.passed, false);
    assert.equal(report.commit.attempted, false);
    assert.equal(report.rollback.realWorkspaceUnchanged, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.deepEqual(report.filesWritten, []);
    assert.equal(fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8'), originalInvoices);
    assert.equal(fs.existsSync(path.join(workspace, 'omega_missing_helper.py')), false);

    const healingAudits = audits.filter((entry) => entry.action === 'v6.healing');
    assert.equal(healingAudits.length, 1);
    const healing = healingAudits[0].outcome as {
      status: string;
      originalErrorCode: string;
      failureReason: string;
      attempts: number;
      changedFiles: string[];
      reVerificationRan: boolean;
      attemptEvidence: Array<{
        accepted: boolean;
        patchId: string;
        changedFiles: string[];
        issues: Array<{ kind: string }>;
      }>;
    };
    assert.equal(healing.status, 'rejected');
    assert.equal(healing.originalErrorCode, 'TEST_FAILED');
    assert.equal(healing.attempts, 1);
    assert.equal(healing.reVerificationRan, false);
    assert.match(healing.failureReason, /outside ticket targets/);
    assert.equal(healing.attemptEvidence.length, 1);
    assert.equal(healing.attemptEvidence[0].accepted, true);
    assert.equal(healing.attemptEvidence[0].patchId, 'py-missing-module:omega_missing_helper');
    assert.deepEqual(healing.attemptEvidence[0].changedFiles, ['omega_missing_helper.py']);
    assert.deepEqual(healing.attemptEvidence[0].issues.map((issue) => issue.kind), ['python_missing_module']);
    assert.ok(healing.changedFiles.includes('omega_missing_helper.py'));
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket maps abort during closed-loop healing to ABORTED with original verification details', async () => {
  const root = createTempRoot('omega-v6-heal-abort-');
  const workspace = path.join(root, 'pos');
  try {
    materializeBlueprint({
      blueprintId: 'desktop-pos-repair-suite',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ShopPOS',
      clientName: 'Acme',
    });
    const originalInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    const brokenInvoices = `${originalInvoices.trimEnd()}\n\ndef currency_label(amount, currency='EGP')\n    return str(amount) + ' ' + str(currency)\n`;
    const controller = new AbortController();
    const audits: Array<{ action: string; outcome: unknown }> = [];

    const report = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Abort once verification fails and healing would begin',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      signal: controller.signal,
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added currency_label helper with a syntax defect.',
            files: [{ path: 'invoices.py', content: brokenInvoices }],
            unresolved: [],
          }),
        }),
        audit: (entry) => {
          audits.push({ action: entry.action, outcome: entry.outcome });
          const outcome = entry.outcome as { passed?: boolean } | undefined;
          if (entry.action === 'v6.verification' && outcome?.passed === false) {
            controller.abort(new Error('caller cancelled during healing'));
          }
        },
      },
    });

    assert.equal(report.passed, false);
    assert.equal(report.accepted, false);
    assert.equal(report.rolledBack, true);
    assert.equal(report.verificationRan, false);
    assert.equal(report.errorCode, 'ABORTED');
    assert.equal(report.verification.passed, false);
    assert.equal(report.verification.errorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal(report.commit.attempted, false);
    assert.equal(report.rollback.realWorkspaceUnchanged, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.equal(fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8'), originalInvoices);

    const healingAudits = audits.filter((entry) => entry.action === 'v6.healing');
    assert.equal(healingAudits.length, 1);
    const healing = healingAudits[0].outcome as {
      status: string;
      originalErrorCode: string;
      reVerificationRan: boolean;
      changedFiles: string[];
    };
    assert.equal(healing.status, 'aborted');
    assert.equal(healing.originalErrorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal(healing.reVerificationRan, false);
    assert.deepEqual(healing.changedFiles, []);
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket runs real C17 syntax, compile and host execution without leaking build artifacts', async () => {
  const root = createTempRoot('omega-v6-c-');
  const workspace = path.join(root, 'firmware');
  try {
    materializeBlueprint({
      blueprintId: 'embedded-mcu-firmware',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ProbeMCU',
      clientName: 'Acme',
    });
    const originalHeader = fs.readFileSync(path.join(workspace, 'src/ring_buffer.h'), 'utf8');
    const updatedHeader = `${originalHeader.trimEnd()}\n/* v6 ring buffer receipt */\n`;

    const report = await executeV6Ticket({
      blueprintId: 'embedded-mcu-firmware',
      brief: 'Document ring buffer invariants in header',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Annotated ring buffer header without changing behavior.',
            files: [{ path: 'src/ring_buffer.h', content: updatedHeader }],
            unresolved: [],
          }),
        }),
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.accepted, true);
    assert.equal(report.verificationRan, true);
    assert.deepEqual(report.filesWritten, ['src/ring_buffer.h']);
    const stepIds = report.verification.steps.map((step) => step.id);
    assert.ok(stepIds.includes('c_syntax'));
    assert.ok(stepIds.includes('c_compile'));
    assert.ok(stepIds.includes('c_run'));
    assert.ok(report.verification.steps.every((step) => step.passed));
    const cRun = report.verification.steps.find((step) => step.id === 'c_run');
    assert.ok(cRun && cRun.stdout.includes('ALL TESTS PASSED'));
    assert.equal(report.commit.committed, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.ok(fs.readFileSync(path.join(workspace, 'src/ring_buffer.h'), 'utf8').includes('v6 ring buffer receipt'));
    assert.equal(fs.existsSync(path.join(workspace, 'host_selftest')), false);
    assert.equal(fs.existsSync(path.join(workspace, 'host_selftest.exe')), false);
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket commits multiple files atomically and isolates throwing observers', async () => {
  const root = createTempRoot('omega-v6-multifile-');
  const workspace = path.join(root, 'saas');
  try {
    materializeBlueprint({
      blueprintId: 'web-saas-rbac',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const baseline = buildBlueprintFileMap('web-saas-rbac', {
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const manifest = JSON.parse(baseline['manifest.json']) as Record<string, unknown>;
    manifest.delivery = 'v6-atomic-multi-file';
    const pkg = JSON.parse(baseline['package.json']) as Record<string, unknown>;
    pkg.description = 'Updated by v6 multi-file commit';
    const sql = `${baseline['migrations/001_init.sql'].trimEnd()}\n-- v6 multi-file receipt\n`;
    let eventObserverCalls = 0;
    let auditObserverCalls = 0;

    const report = await executeV6Ticket({
      blueprintId: 'web-saas-rbac',
      brief: 'Update manifest, migration receipt and package metadata',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T1.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Updated manifest, migration and package metadata.',
            files: [
              { path: 'manifest.json', content: JSON.stringify(manifest, null, 2) },
              { path: 'migrations/001_init.sql', content: sql },
              { path: 'package.json', content: JSON.stringify(pkg, null, 2) },
            ],
            unresolved: [],
          }),
        }),
        onEvent: () => {
          eventObserverCalls += 1;
          throw new Error('event observer failure');
        },
        audit: () => {
          auditObserverCalls += 1;
          throw new Error('audit observer failure');
        },
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.accepted, true);
    assert.equal(report.verificationRan, true);
    assert.deepEqual(report.filesWritten, ['manifest.json', 'migrations/001_init.sql', 'package.json']);
    assert.deepEqual(report.commit.files, ['manifest.json', 'migrations/001_init.sql', 'package.json']);
    const stepIds = report.verification.steps.map((step) => step.id);
    assert.ok(stepIds.includes('json_syntax:manifest.json'));
    assert.ok(stepIds.includes('json_syntax:package.json'));
    assert.ok(stepIds.includes('typescript_tests'));
    assert.ok(report.verification.steps.every((step) => step.passed));
    assert.ok(eventObserverCalls > 0);
    assert.ok(auditObserverCalls > 0);
    assert.equal(report.rollback.discardedSandbox, true);

    const manifestOnDisk = JSON.parse(fs.readFileSync(path.join(workspace, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    const pkgOnDisk = JSON.parse(fs.readFileSync(path.join(workspace, 'package.json'), 'utf8')) as Record<string, unknown>;
    assert.equal(manifestOnDisk.delivery, 'v6-atomic-multi-file');
    assert.equal(pkgOnDisk.description, 'Updated by v6 multi-file commit');
    assert.ok(fs.readFileSync(path.join(workspace, 'migrations/001_init.sql'), 'utf8').includes('v6 multi-file receipt'));
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket aborts fail-closed before dispatch and restores on abort before commit', async () => {
  const root = createTempRoot('omega-v6-abort-');
  const workspace = path.join(root, 'pos');
  try {
    materializeBlueprint({
      blueprintId: 'desktop-pos-repair-suite',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ShopPOS',
      clientName: 'Acme',
    });
    const originalInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    const updatedInvoices = `${originalInvoices.trimEnd()}\n\ndef abort_probe():\n    return True\n`;

    const preAborted = new AbortController();
    preAborted.abort(new Error('caller cancelled before start'));
    let synthCalls = 0;
    const before = sandboxDirs();
    const abortedReport = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Abort before dispatch',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      signal: preAborted.signal,
      deps: {
        synthesize: async () => {
          synthCalls += 1;
          return {
            text: JSON.stringify({
              architectureSummary: 'Should never be called.',
              files: [{ path: 'invoices.py', content: updatedInvoices }],
              unresolved: [],
            }),
          };
        },
      },
    });
    assert.equal(synthCalls, 0);
    assert.equal(abortedReport.passed, false);
    assert.equal(abortedReport.accepted, false);
    assert.equal(abortedReport.rolledBack, true);
    assert.equal(abortedReport.verificationRan, false);
    assert.equal(abortedReport.errorCode, 'ABORTED');
    assert.equal(abortedReport.dispatch.errorCode, 'ABORTED');
    assert.equal(abortedReport.verification.ran, false);
    assert.equal(abortedReport.commit.attempted, false);
    assert.equal(abortedReport.rollback.realWorkspaceUnchanged, true);
    assert.equal(abortedReport.rollback.discardedSandbox, true);
    assert.equal(fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8'), originalInvoices);
    assertNoNewSandboxes(before);

    const midAbort = new AbortController();
    const beforeCommitReport = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Abort after verification passes but before commit',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      signal: midAbort.signal,
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added abort_probe helper.',
            files: [{ path: 'invoices.py', content: updatedInvoices }],
            unresolved: [],
          }),
        }),
        onEvent: (event) => {
          if (
            event.type === 'v6.ticket_progress' &&
            event.phase === 'deterministic_verification' &&
            event.status === 'completed'
          ) {
            midAbort.abort(new Error('caller cancelled before commit'));
          }
        },
      },
    });

    assert.equal(beforeCommitReport.passed, false);
    assert.equal(beforeCommitReport.accepted, false);
    assert.equal(beforeCommitReport.rolledBack, true);
    assert.equal(beforeCommitReport.verificationRan, false);
    assert.equal(beforeCommitReport.errorCode, 'ABORTED');
    assert.equal(beforeCommitReport.verification.ran, true);
    assert.equal(beforeCommitReport.verification.passed, true);
    assert.equal(beforeCommitReport.commit.attempted, false);
    assert.equal(beforeCommitReport.commit.committed, false);
    assert.equal(beforeCommitReport.rollback.realWorkspaceUnchanged, true);
    assert.equal(beforeCommitReport.rollback.discardedSandbox, true);
    assert.equal(fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8'), originalInvoices);
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket maps overall verification deadline to VERIFICATION_TIMEOUT and rolls back', async () => {
  const root = createTempRoot('omega-v6-timeout-');
  const workspace = path.join(root, 'slow');
  try {
    fs.mkdirSync(workspace, { recursive: true });
    const slowTest =
      'import time\n' +
      'import unittest\n\n' +
      'class SlowProbe(unittest.TestCase):\n' +
      '    def test_slow(self):\n' +
      '        time.sleep(5)\n\n' +
      "if __name__ == '__main__':\n" +
      '    unittest.main()\n';
    fs.writeFileSync(path.join(workspace, 'test_slow.py'), slowTest, 'utf8');
    const plan = {
      id: 'plan-slow-timeout-probe',
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Verify deterministic overall timeout mapping',
      targetLang: 'en',
      phases: [
        {
          id: '4_VERIFICATION_HARDENING',
          titleAr: 'Phase 4',
          titleEn: 'Phase 4 — Verification & Hardening',
          ticketIds: ['T4.1'],
          fileCount: 1,
        },
      ],
      tickets: [
        {
          id: 'T4.1',
          phase: '4_VERIFICATION_HARDENING',
          titleAr: 'Slow test probe',
          titleEn: 'Slow test probe',
          objective: 'Ensure verification deadline maps to VERIFICATION_TIMEOUT',
          files: ['test_slow.py'],
          dependsOn: [],
          acceptance: ['timeout is reported precisely'],
          prompt: 'Update the slow Python unittest probe.',
          contextChars: 0,
          testGate: 'python3 -m unittest discover -v',
        },
      ],
      totalFiles: 1,
      maxPromptChars: 200,
      createdAt: new Date().toISOString(),
    };
    const changed = `${slowTest}\n# v6 timeout probe change\n`;
    const started = performance.now();
    const report = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      workspaceDir: workspace,
      ticketId: 'T4.1',
      plan,
      allowedRoots: [root],
      verificationTimeoutMs: 300,
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Updated slow test file.',
            files: [{ path: 'test_slow.py', content: changed }],
            unresolved: [],
          }),
        }),
      },
    });
    const elapsedMs = performance.now() - started;

    assert.ok(elapsedMs < 8_000, `timeout took too long: ${Math.round(elapsedMs)}ms`);
    assert.equal(report.passed, false);
    assert.equal(report.accepted, false);
    assert.equal(report.rolledBack, true);
    assert.equal(report.verificationRan, false);
    assert.equal(report.errorCode, 'VERIFICATION_TIMEOUT');
    assert.equal(report.verification.ran, true);
    assert.equal(report.verification.passed, false);
    assert.equal(report.verification.errorCode, 'VERIFICATION_TIMEOUT');
    assert.equal(report.commit.attempted, false);
    assert.equal(report.rollback.realWorkspaceUnchanged, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.equal(fs.readFileSync(path.join(workspace, 'test_slow.py'), 'utf8'), slowTest);
  } finally {
    removeDir(root);
  }
});

test('runDeterministicVerification enforces NO_TESTS_RAN, tool availability, JSON syntax, symlink confinement and compiler consistency', async () => {
  const root = createTempRoot('omega-v6-verify-errors-');
  try {
    const pyWs = path.join(root, 'py');
    fs.mkdirSync(pyWs, { recursive: true });
    fs.writeFileSync(path.join(pyWs, 'app.py'), 'VALUE = 1\n', 'utf8');
    fs.writeFileSync(
      path.join(pyWs, 'test_empty.py'),
      'import unittest\n\nclass Empty(unittest.TestCase):\n    pass\n',
      'utf8',
    );
    const pyBlueprint = { id: 'py-probe', testCommand: 'python3 -m unittest discover -v' };

    const noTests = await runDeterministicVerification({
      workspaceDir: pyWs,
      blueprint: pyBlueprint,
      targetFiles: ['app.py'],
    });
    assert.equal(noTests.passed, false);
    assert.equal(noTests.errorCode, 'NO_TESTS_RAN');
    const failedStep = noTests.steps.find((step) => !step.passed);
    assert.equal(failedStep?.id, 'python_tests');
    assert.equal(failedStep?.errorCode, 'NO_TESTS_RAN');

    const missingTool = await runDeterministicVerification({
      workspaceDir: pyWs,
      blueprint: pyBlueprint,
      targetFiles: ['app.py'],
      env: { OMEGA_PYTHON: path.join(root, 'missing-python-interpreter') },
    });
    assert.equal(missingTool.passed, false);
    assert.equal(missingTool.errorCode, 'VERIFICATION_TOOL_MISSING');

    fs.writeFileSync(path.join(pyWs, 'broken.json'), '{ "broken": ', 'utf8');
    const badJson = await runDeterministicVerification({
      workspaceDir: pyWs,
      blueprint: pyBlueprint,
      targetFiles: ['broken.json'],
    });
    assert.equal(badJson.passed, false);
    assert.equal(badJson.errorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal(badJson.steps[0]?.id, 'json_syntax:broken.json');

    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'secret.json'), '{"ok":true}\n', 'utf8');
    createDirLink(outside, path.join(pyWs, 'linked-outside'));
    const symlinked = await runDeterministicVerification({
      workspaceDir: pyWs,
      blueprint: pyBlueprint,
      targetFiles: ['linked-outside/secret.json'],
    });
    assert.equal(symlinked.passed, false);
    assert.equal(symlinked.errorCode, 'TEST_FILE_MISSING');
    assert.match(symlinked.errorDetail || '', /symlink is forbidden/i);

    const cWs = path.join(root, 'c');
    fs.mkdirSync(cWs, { recursive: true });
    fs.writeFileSync(
      path.join(cWs, 'probe.c'),
      '#include <stdio.h>\nint main(void) { puts("ok"); return 0; }\n',
      'utf8',
    );
    const gccReport = await runDeterministicVerification({
      workspaceDir: cWs,
      blueprint: {
        id: 'c-probe',
        testCommand: 'gcc -O2 -std=c17 -Wall probe.c -o gcc_probe && ./gcc_probe',
      },
      targetFiles: ['probe.c'],
    });
    assert.equal(gccReport.passed, true);
    const gccSyntax = gccReport.steps.find((step) => step.id === 'c_syntax');
    assert.ok(gccSyntax && gccSyntax.command.startsWith('gcc '));
    assert.ok(gccReport.steps.every((step) => step.passed));
  } finally {
    removeDir(root);
  }
});

test('executeV6Batch rejects invalid plan DAG/phases and pipeline rejects symlinked workspace entries before model', async () => {
  const root = createTempRoot('omega-v6-integrity-');
  try {
    const emptyWs = path.join(root, 'empty');
    fs.mkdirSync(emptyWs, { recursive: true });
    const basePlan = decomposeCommercialMission({
      brief: 'Integrity probe',
      blueprintId: 'web-saas-rbac',
      targetLang: 'en',
    });

    const unknownDep = structuredClone(basePlan);
    unknownDep.tickets[0].dependsOn = ['T9.9'];
    const forwardDep = structuredClone(basePlan);
    forwardDep.tickets[0].dependsOn = [forwardDep.tickets[1].id];
    const selfDep = structuredClone(basePlan);
    selfDep.tickets[1].dependsOn.push(selfDep.tickets[1].id);
    const missingPhase = structuredClone(basePlan);
    missingPhase.phases = missingPhase.phases.filter((phase) => phase.id !== '1_FOUNDATION_SCHEMA');
    const unknownPhaseTicket = structuredClone(basePlan);
    unknownPhaseTicket.phases[0].ticketIds = ['T9.9'];
    const badFileCount = structuredClone(basePlan);
    badFileCount.phases[0].fileCount = 999;

    const invalidCases: Array<[string, unknown]> = [
      ['unknown dependency', unknownDep],
      ['forward dependency', forwardDep],
      ['self dependency', selfDep],
      ['ticket missing from phases', missingPhase],
      ['unknown ticket in phase', unknownPhaseTicket],
      ['phase fileCount mismatch', badFileCount],
    ];
    for (const [label, invalidPlan] of invalidCases) {
      await assert.rejects(
        executeV6Batch({
          blueprintId: 'web-saas-rbac',
          workspaceDir: emptyWs,
          plan: invalidPlan,
          allowedRoots: [root],
        }),
        (err: unknown) => err instanceof V6PipelineError && err.code === 'INVALID_PLAN',
        label,
      );
    }

    const realWs = path.join(root, 'saas');
    materializeBlueprint({
      blueprintId: 'web-saas-rbac',
      targetDir: realWs,
      allowedRoots: [root],
      projectName: 'OmegaSaaS',
      clientName: 'Acme',
    });
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'escape.txt'), 'outside\n', 'utf8');
    createDirLink(outside, path.join(realWs, 'linked-outside'));
    const before = sandboxDirs();
    let synthCalls = 0;
    await assert.rejects(
      executeV6Ticket({
        blueprintId: 'web-saas-rbac',
        brief: 'Must reject symlinked workspace entries',
        targetLang: 'en',
        workspaceDir: realWs,
        ticketId: 'T2.1',
        allowedRoots: [root],
        deps: {
          synthesize: async () => {
            synthCalls += 1;
            return {
              text: JSON.stringify({
                architectureSummary: 'Should never run.',
                files: [{ path: 'src/rbac.ts', content: 'export const untouched = true;\n' }],
                unresolved: [],
              }),
            };
          },
        },
      }),
      (err: unknown) => (err as { code?: string }).code === 'PATH_ESCAPE',
    );
    assert.equal(synthCalls, 0);
    assertNoNewSandboxes(before);
  } finally {
    removeDir(root);
  }
});

test('readWorkspaceFileMap enforces per-file payload, cumulative context and RSS memory budgets', () => {
  const root = createTempRoot('omega-v6-filemap-budget-');
  try {
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'small.txt'), 'hello', 'utf8');
    fs.writeFileSync(path.join(root, 'src', 'second.txt'), 'world', 'utf8');
    const lowMemory = () => ({ rss: 1024 * 1024, heapUsed: 512 * 1024 });

    const perFileGuard = new MemoryBudgetGuard({ maxPayloadBytes: 4, readMemory: lowMemory });
    assert.throws(
      () => readWorkspaceFileMap(root, { guard: perFileGuard }),
      (err: unknown) => err instanceof MemoryBudgetError && err.code === 'PAYLOAD_LIMIT_EXCEEDED',
    );

    const contextGuard = new MemoryBudgetGuard({ maxPayloadBytes: 8, maxContextBytes: 8, readMemory: lowMemory });
    assert.throws(
      () => readWorkspaceFileMap(root, { guard: contextGuard }),
      (err: unknown) => err instanceof MemoryBudgetError && err.code === 'CONTEXT_LIMIT_EXCEEDED',
    );

    const rssGuard = new MemoryBudgetGuard({
      maxRssBytes: 1024,
      readMemory: () => ({ rss: 2048, heapUsed: 512 }),
    });
    assert.throws(
      () => readWorkspaceFileMap(root, { guard: rssGuard }),
      (err: unknown) => err instanceof MemoryBudgetError && err.code === 'MEMORY_BUDGET_EXCEEDED',
    );

    const map = readWorkspaceFileMap(root, { guard: new MemoryBudgetGuard({ readMemory: lowMemory }) });
    assert.deepEqual(map, { 'src/second.txt': 'world', 'src/small.txt': 'hello' });

    fs.writeFileSync(path.join(root, 'oversized.bin'), Buffer.alloc(512 * 1024 + 1, 0x61));
    assert.throws(
      () => readWorkspaceFileMap(root),
      (err: unknown) => err instanceof MemoryBudgetError && err.code === 'PAYLOAD_LIMIT_EXCEEDED',
    );
    fs.rmSync(path.join(root, 'oversized.bin'));

    for (const name of ['a.bin', 'b.bin', 'c.bin']) {
      fs.writeFileSync(path.join(root, name), Buffer.alloc(400 * 1024, 0x62));
    }
    assert.throws(
      () => readWorkspaceFileMap(root),
      (err: unknown) => err instanceof MemoryBudgetError && err.code === 'CONTEXT_LIMIT_EXCEEDED',
    );
  } finally {
    removeDir(root);
  }
});

test('executeV6Ticket rejects closed-loop healing with PAYLOAD_LIMIT_EXCEEDED when the workspace exceeds the payload cap', async () => {
  const root = createTempRoot('omega-v6-heal-budget-');
  const workspace = path.join(root, 'pos');
  try {
    materializeBlueprint({
      blueprintId: 'desktop-pos-repair-suite',
      targetDir: workspace,
      allowedRoots: [root],
      projectName: 'ShopPOS',
      clientName: 'Acme',
    });
    const originalInvoices = fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8');
    const brokenInvoices = `${originalInvoices.trimEnd()}\n\ndef currency_label(amount, currency='EGP')\n    return str(amount) + ' ' + str(currency)\n`;
    const oversizedName = 'oversized-note.txt';
    const oversizedContent = 'x'.repeat(512 * 1024 + 1);
    fs.writeFileSync(path.join(workspace, oversizedName), oversizedContent, 'utf8');
    const audits: Array<{ action: string; outcome: unknown }> = [];
    const before = sandboxDirs();

    const report = await executeV6Ticket({
      blueprintId: 'desktop-pos-repair-suite',
      brief: 'Add currency label helper to invoices module',
      targetLang: 'en',
      workspaceDir: workspace,
      ticketId: 'T2.1',
      allowedRoots: [root],
      deps: {
        synthesize: async () => ({
          text: JSON.stringify({
            architectureSummary: 'Added currency_label helper with a syntax defect repaired by deterministic healing.',
            files: [{ path: 'invoices.py', content: brokenInvoices }],
            unresolved: [],
          }),
        }),
        audit: (entry) => audits.push({ action: entry.action, outcome: entry.outcome }),
      },
    });

    assert.equal(report.passed, false);
    assert.equal(report.accepted, false);
    assert.equal(report.rolledBack, true);
    assert.equal(report.errorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal(report.verificationRan, false);
    assert.equal(report.commit.attempted, false);
    assert.equal(report.rollback.realWorkspaceUnchanged, true);
    assert.equal(report.rollback.discardedSandbox, true);
    assert.equal(fs.readFileSync(path.join(workspace, 'invoices.py'), 'utf8'), originalInvoices);
    assert.equal(fs.readFileSync(path.join(workspace, oversizedName), 'utf8'), oversizedContent);

    const healingAudits = audits.filter((entry) => entry.action === 'v6.healing');
    assert.equal(healingAudits.length, 1);
    const healing = healingAudits[0].outcome as {
      status: string;
      originalErrorCode: string;
      failureReason: string;
      attempts: number;
      attemptEvidence: unknown[];
    };
    assert.equal(healing.status, 'rejected');
    assert.equal(healing.originalErrorCode, 'SYNTAX_CHECK_FAILED');
    assert.equal(healing.attempts, 0);
    assert.deepEqual(healing.attemptEvidence, []);
    assert.match(healing.failureReason, /PAYLOAD_LIMIT_EXCEEDED/);
    assertNoNewSandboxes(before);
  } finally {
    removeDir(root);
  }
});

