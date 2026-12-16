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
import {
  executeV6Batch,
  executeV6Ticket,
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
