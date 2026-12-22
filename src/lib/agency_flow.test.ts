/**
 * End-to-end agency flow across all four business layers.
 *
 * Proves the layers compose into one operating loop:
 *   intake → contract registration → change requests → invoicing →
 *   release pack + human sign-off → delivery → support ticket →
 *   CI closure + pre-delivery readiness.
 *
 * The threat model document is read from the repository so the test also guards
 * the machine-readable read-gap anchor added to `docs/sandbox-threat-model.md`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { runIntake, type IntakeRequest } from './intake/intake_engine';
import { buildReleasePack, isDeliverable, recordSignOff, type GateResult } from './release/release_packager';
import {
  advanceProject,
  createInvoice,
  decideChangeRequest,
  linkChangeRequestTickets,
  registerClient,
  registerProject,
  raiseChangeRequest,
  setInvoiceStatus,
} from './billing/billing_ledger';
import { createMemoryLedgerStore, LedgerError } from './billing/ledger_store';
import { openSupportTicket, ticketsForCommit, transitionSupportTicket } from './support/support_desk';
import { evaluateCiClosure, READ_GAP_MARKER } from './support/ci_closure';
import { runPreDeliveryCheck } from './support/pre_delivery';

const AT = '2026-12-19T09:00:00.000Z';

function clientBrief(): IntakeRequest {
  return {
    clientName: 'Northwind Trading',
    projectTitle: 'Warehouse portal with offline stock counting',
    rawBrief:
      'Field staff must count stock while offline and sync later. Managers need RBAC logins, an ' +
      'audit trail for every adjustment, a responsive dashboard and an exportable report. Data ' +
      'stays in SQLite with parameterized queries and every route validates its input explicitly.',
    blueprintId: 'web-saas-rbac',
    currency: 'USD',
    urgency: 'standard',
    startDate: '2026-01-05',
    deliveryDeadline: '2026-06-01',
  };
}

function greenGates(): GateResult[] {
  const at = AT;
  return [
    { id: 'unit_tests', labelAr: 'اختبارات', labelEn: 'Unit tests', status: 'passed', required: true, detail: '349 tests, 0 failures', at },
    { id: 'build', labelAr: 'بناء', labelEn: 'Build', status: 'passed', required: true, detail: 'vite production bundle', at },
    { id: 'secret_scan', labelAr: 'فحص الأسرار', labelEn: 'Secret scan', status: 'passed', required: true, detail: 'findings=0', at },
    { id: 'sandbox_isolation', labelAr: 'العزل', labelEn: 'Sandbox isolation', status: 'passed', required: true, detail: 'bwrap + Seatbelt e2e', at },
    { id: 'e2e', labelAr: 'اختبارات شاملة', labelEn: 'E2E', status: 'passed', required: false, detail: 'playwright suite green', at },
  ];
}

function readThreatModel(): string {
  return fs.readFileSync(fileURLToPath(new URL('../../docs/sandbox-threat-model.md', import.meta.url)), 'utf8');
}

test('a client request travels through all four layers into a delivered, invoiced project', () => {
  // --- Layer 1: intake -----------------------------------------------------
  const intake = runIntake(clientBrief());
  assert.ok(intake.scope.inScope.length > 0);
  const contractTickets = intake.plan.plan.tickets.map((ticket) => ticket.id);
  assert.ok(contractTickets.length > 0);

  // --- Layer 3: contract registration --------------------------------------
  const store = createMemoryLedgerStore();
  const client = registerClient(store, { name: intake.clientName, email: 'ap@northwind.example', at: AT });
  const project = registerProject(store, {
    clientId: client.id,
    title: intake.projectTitle,
    currency: intake.currency,
    contractedAmount: intake.proposal.pricing.total,
    planId: intake.plan.plan.id,
    scopeRef: intake.scope.id,
    contractTicketIds: contractTickets,
    at: AT,
  });
  assert.equal(project.status, 'contracted');
  assert.equal(store.load().projects[0].contractedAmount, intake.proposal.pricing.total);

  // A change outside the contract is rejected, not absorbed.
  const outside = raiseChangeRequest(store, {
    projectId: project.id,
    title: 'Native iOS companion app',
    description: 'Client now asks for a native iOS companion application after signing.',
    estimatedHours: 40,
    amount: 2_400,
    at: AT,
  });
  assert.throws(
    () => linkChangeRequestTickets(store, outside.id, ['T9.9']),
    (error: unknown) => error instanceof LedgerError && error.code === 'OUT_OF_CONTRACT',
  );
  const rejectedOutside = decideChangeRequest(store, outside.id, 'rejected', 'Outside the signed scope; quoted as a new engagement.', { at: AT });
  assert.equal(rejectedOutside.status, 'rejected');

  // A change that maps onto a contracted ticket is accepted and delivered.
  const inside = raiseChangeRequest(store, {
    projectId: project.id,
    title: 'CSV export column set',
    description: 'Add the stock movement columns the client listed to the CSV export.',
    estimatedHours: 4,
    amount: 320,
    at: AT,
  });
  linkChangeRequestTickets(store, inside.id, [contractTickets[0]]);
  decideChangeRequest(store, inside.id, 'accepted', 'Maps onto an in-contract ticket.', { at: AT });

  // --- Layer 3: milestone invoicing ----------------------------------------
  const milestone = intake.schedule.milestones[0];
  const invoice = createInvoice(store, {
    projectId: project.id,
    lines: [{ description: milestone.nameEn, quantity: 1, unitAmount: milestone.amount }],
    issueDate: '2026-01-05',
    dueDate: '2026-02-04',
    at: AT,
  });
  assert.equal(invoice.total, milestone.amount);
  assert.throws(
    () => setInvoiceStatus(store, invoice.id, 'paid', { at: AT }),
    (error: unknown) => error instanceof LedgerError && error.code === 'INVALID_TRANSITION',
  );
  setInvoiceStatus(store, invoice.id, 'sent', { at: AT });
  setInvoiceStatus(store, invoice.id, 'paid', { at: AT });
  assert.equal(store.load().invoices[0].status, 'paid');

  // --- Layer 2: release pack + human sign-off ------------------------------
  const pack = buildReleasePack({
    projectTitle: intake.projectTitle,
    clientName: intake.clientName,
    version: '1.0.0',
    commit: '346cf00',
    gates: greenGates(),
    testReport: { total: 349, passed: 345, failed: 0, skipped: 4, source: 'npm test (node:test)' },
    changelog: intake.plan.plan.tickets.map((ticket) => `${ticket.id}: ${ticket.titleEn}`),
    runSteps: {
      ar: ['ثبّت الاعتماديات', 'شغّل الخادم على 127.0.0.1'],
      en: ['Install dependencies', 'Start the server on 127.0.0.1'],
    },
    rollback: {
      strategyAr: 'العودة إلى الالتزام السابق',
      strategyEn: 'Restore the previous commit from the snapshot',
      stepsAr: ['أوقف الخادم', 'استعد النسخة الاحتياطية'],
      stepsEn: ['Stop the server', 'Restore the snapshot'],
      snapshotRef: 'backup-2026-12-18',
      verified: true,
    },
    risks: [
      {
        id: 'R-1',
        severity: 'medium',
        titleAr: 'تعارضات تزامن نادرة',
        titleEn: 'Rare sync conflicts',
        mitigationAr: 'حل تعارضات حتمي مغطى بالاختبارات',
        mitigationEn: 'Deterministic conflict resolution covered by tests',
      },
    ],
    limitations: ['Windows has no file-level sandboxing (Job Object only)'],
  });

  assert.equal(pack.gateReport.readyForDelivery, true);
  assert.equal(isDeliverable(pack), false, 'a green pack still needs a human');
  const signed = recordSignOff(pack, { decision: 'approved', approvedBy: 'Bashar', role: 'delivery owner', at: AT });
  assert.equal(isDeliverable(signed), true);

  // --- Delivery -------------------------------------------------------------
  const delivered = advanceProject(store, project.id, 'in_delivery', { at: AT });
  assert.equal(delivered.status, 'in_delivery');
  const handedOver = advanceProject(store, project.id, 'delivered', { deliveredCommit: signed.commit, at: AT });
  assert.equal(handedOver.deliveredCommit, '346cf00');

  // --- Layer 4: support against the delivered commit ------------------------
  const ticket = openSupportTicket({
    ticketNumber: 1,
    projectId: project.id,
    releasedVersion: signed.version,
    deliveredCommit: handedOver.deliveredCommit!,
    severity: 'sev2',
    description: 'CSV export drops the adjustment reason column on the delivered build.',
    openedAt: AT,
  });
  const investigating = transitionSupportTicket(ticket, 'investigating', { at: AT, note: 'Reproduced on 1.0.0' });
  const fixed = transitionSupportTicket(investigating, 'fixed', { at: AT, note: 'Column mapping corrected' });
  const verified = transitionSupportTicket(fixed, 'verified', { at: AT, note: 'Re-tested against 346cf00' });
  const closed = transitionSupportTicket(verified, 'closed', {
    at: AT,
    note: 'Client confirmed the fix',
    resolution: 'Restored the adjustment reason column in the CSV writer.',
  });
  assert.equal(closed.status, 'closed');
  assert.equal(ticketsForCommit([closed], '346cf00').length, 1);
  assert.equal(ticketsForCommit([closed], 'aaa1111').length, 0);

  // --- Layer 4: CI closure against the real threat model document ----------
  const doc = readThreatModel();
  assert.ok(doc.includes(READ_GAP_MARKER), 'the read-gap anchor must stay in docs/sandbox-threat-model.md');
  const closure = evaluateCiClosure({
    commitHistory: ['31aa91d', '346cf00', 'aaa1111', 'bbb2222'],
    runs: [
      { job: 'verify', commit: 'bbb2222', conclusion: 'success' },
      { job: 'verify-macos-sandbox', commit: 'bbb2222', conclusion: 'success' },
    ],
    threatModelDoc: doc,
  });
  assert.equal(closure.closed, true, `CI loop must close, blockers: ${closure.blockers.join(', ')}`);
  assert.equal(closure.readGapDocumented, true);

  // ...but without a green macOS run it stays open.
  const stillOpen = evaluateCiClosure({
    commitHistory: ['31aa91d', '346cf00', 'aaa1111', 'bbb2222'],
    runs: [{ job: 'verify', commit: 'bbb2222', conclusion: 'success' }],
    threatModelDoc: doc,
  });
  assert.equal(stillOpen.closed, false);
  assert.ok(stillOpen.blockers.some((item) => item.startsWith('NO_RUNS_SINCE_BASELINE:verify-macos-sandbox')));

  // --- Layer 4: pre-delivery readiness (fake runner, real stage list) ------
  const readiness = runPreDeliveryCheck({
    run: (stage) => ({ ok: true, detail: `${stage.id} passed`, exitCode: 0 }),
    now: () => AT,
  });
  assert.equal(readiness.ready, true);
  assert.deepEqual(
    readiness.results.map((result) => result.id),
    ['check', 'build', 'e2e', 'secrets'],
  );

  // The ledger survives a round-trip with every layer's records intact.
  const persisted = JSON.parse(JSON.stringify(store.load())) as ReturnType<typeof store.load>;
  assert.equal(persisted.clients.length, 1);
  assert.equal(persisted.projects.length, 1);
  assert.equal(persisted.changeRequests.length, 2);
  assert.equal(persisted.invoices.length, 1);
  assert.equal(persisted.invoices[0].status, 'paid');
});
