/**
 * Operator-surface tests for the four business layers (agency_routes.ts).
 *
 * The layer modules are covered by their own unit tests; this file proves the
 * HTTP contract on top of them over a real socket: happy paths, fail-closed
 * status codes (400/404/422/500) and the audit trail every mutation leaves.
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';

import { registerAgencyRoutes } from './agency_routes';
import { READ_GAP_MARKER } from './support/ci_closure';

const AT = '2026-12-19T10:00:00.000Z';

const BRIEF =
  'We need a warehouse portal where field staff can count stock while offline and later sync ' +
  'the counts. Managers need RBAC logins, an audit trail of every stock adjustment, a ' +
  'responsive dashboard and an exportable report. Data lives in SQLite with parameterized ' +
  'queries and every route must be explicitly validated before use.';

let baseUrl = '';
let closeServer: () => Promise<void> = () => Promise.resolve();
const auditLog: string[] = [];
/** Data directory shared by every server this file boots (restart tests). */
let dataDir = '';

interface ApiResponse {
  status: number;
  json: Record<string, unknown>;
}

async function post(route: string, body: unknown): Promise<ApiResponse> {
  const response = await fetch(baseUrl + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

async function get(route: string): Promise<{ status: number; text: string; json: Record<string, unknown> }> {
  const response = await fetch(baseUrl + route);
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: response.status, text, json };
}

function errorOf(response: ApiResponse): { code: string; error: string } {
  return response.json as { code: string; error: string };
}

before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agency-routes-'));
  dataDir = dir;
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerAgencyRoutes(app, {
    ledgerPath: path.join(dir, 'agency-ledger.json'),
    audit: (action, target) => {
      auditLog.push(`${action}:${target}`);
    },
    projectRoot: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  closeServer = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
});

after(async () => {
  await closeServer();
});

/* --------------------------------- layer 1 -------------------------------- */

test('intake: a valid brief returns a scope document, a v6 plan and a proposal', async () => {
  const response = await post('/api/agency/intake', {
    clientName: 'Northwind Trading',
    projectTitle: 'Warehouse portal with offline stock counting',
    rawBrief: BRIEF,
    blueprintId: 'web-saas-rbac',
    currency: 'USD',
    urgency: 'standard',
  });

  assert.equal(response.status, 201);
  const intake = response.json.intake as Record<string, unknown>;
  assert.equal(intake.contract, 'genesis-omega/intake/v1');
  const plan = intake.plan as { plan: { tickets: unknown[] }; bounds: { maxFilesPerTicket: number } };
  assert.ok(plan.plan.tickets.length > 0, 'the plan must split work into v6 tickets');
  assert.ok(plan.bounds.maxFilesPerTicket > 0, 'every ticket must carry file bounds');
  assert.ok(String(response.json.markdown).includes('#'), 'the markdown export must be a document');
  assert.ok(auditLog.some((entry) => entry.startsWith('agency.intake:')));
});

test('intake: empty and behaviourally contradictory briefs fail closed', async () => {
  const empty = await post('/api/agency/intake', {
    clientName: 'Northwind Trading',
    projectTitle: 'Warehouse portal',
    rawBrief: '   ',
    blueprintId: 'web-saas-rbac',
    currency: 'USD',
    urgency: 'standard',
  });
  assert.equal(empty.status, 400);
  assert.equal(errorOf(empty).code, 'EMPTY_REQUEST');

  const contradictory = await post('/api/agency/intake', {
    clientName: 'Northwind Trading',
    projectTitle: 'Warehouse portal',
    rawBrief: BRIEF,
    blueprintId: 'web-saas-rbac',
    currency: 'USD',
    urgency: 'standard',
    inScope: ['Offline stock counting'],
    outOfScope: ['offline stock counting!'],
  });
  assert.equal(contradictory.status, 422);
  assert.equal(errorOf(contradictory).code, 'CONTRADICTORY_REQUEST');
});

test('intake: records are persisted, listed and re-readable by id', async () => {
  const list = await get('/api/agency/intake');
  assert.equal(list.status, 200);
  const intakes = list.json.intakes as Record<string, unknown>[];
  assert.equal(intakes.length, 1, 'only the valid brief above must be stored');
  const stored = intakes[0];
  assert.equal(stored.contract, 'genesis-omega/intake/v1');

  const detail = await get(`/api/agency/intake/${String(stored.id)}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.json.intake, stored, 'the detail view must return the stored record');

  const missing = await get('/api/agency/intake/intake-0000000000000000');
  assert.equal(missing.status, 404);
  assert.equal(errorOf(missing).code, 'NOT_FOUND');

  // The id is derived from the request, so an identical replay conflicts
  // instead of silently storing a second copy of the same scope.
  const replay = await post('/api/agency/intake', {
    clientName: 'Northwind Trading',
    projectTitle: 'Warehouse portal with offline stock counting',
    rawBrief: BRIEF,
    blueprintId: 'web-saas-rbac',
    currency: 'USD',
    urgency: 'standard',
  });
  assert.equal(replay.status, 409);
  assert.equal(errorOf(replay).code, 'DUPLICATE_ID');
});

/* --------------------------------- layer 2 -------------------------------- */

function packBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const gate = (id: string, status: string, detail: string) => ({
    id,
    labelAr: `فحص ${id}`,
    labelEn: `Check ${id}`,
    status,
    required: true,
    detail,
    at: AT,
  });
  return {
    projectTitle: 'Warehouse Portal',
    clientName: 'Northwind Trading',
    version: '1.0.0',
    commit: '346cf00',
    gates: [
      gate('unit_tests', 'passed', '346 of 350 tests green'),
      gate('build', 'passed', 'vite build completed'),
      gate('secret_scan', 'passed', 'findings=0 scanned=192'),
      gate('sandbox_isolation', 'passed', 'os sandbox 9/9'),
    ],
    testReport: { total: 350, passed: 346, failed: 0, skipped: 4, source: 'npm test (node:test)' },
    changelog: ['Initial delivery of the warehouse portal'],
    runSteps: { ar: ['ثبّت الاعتماديات'], en: ['Install dependencies'] },
    rollback: {
      strategyAr: 'العودة إلى الالتزام السابق عبر نسخة احتياطية',
      strategyEn: 'Restore the previous commit from the backup snapshot',
      stepsAr: ['أوقف الخادم'],
      stepsEn: ['Stop the server'],
      snapshotRef: 'backup-2026-12-18',
      verified: true,
    },
    risks: [
      {
        id: 'RISK-1',
        severity: 'medium',
        titleAr: 'انقطاع الشبكة',
        titleEn: 'Network outage during sync',
        mitigationAr: 'طابور إعادة محاولة محلي',
        mitigationEn: 'Local retry queue',
      },
    ],
    limitations: ['No offline map tiles in v1'],
    ...overrides,
  };
}

/** The failing gate set the red pack below is built from (shared with replay). */
const RED_GATES = [
  { id: 'unit_tests', labelAr: 'فحص unit_tests', labelEn: 'Check unit_tests', status: 'failed', required: true, detail: '12 failing', at: AT },
  { id: 'build', labelAr: 'فحص build', labelEn: 'Check build', status: 'passed', required: true, detail: 'ok', at: AT },
  { id: 'secret_scan', labelAr: 'فحص secret_scan', labelEn: 'Check secret_scan', status: 'passed', required: true, detail: 'ok', at: AT },
  { id: 'sandbox_isolation', labelAr: 'فحص sandbox_isolation', labelEn: 'Check sandbox_isolation', status: 'passed', required: true, detail: 'ok', at: AT },
];

test('release: a pack over a failed gate is never ready and cannot be signed off', async () => {
  const broken = await post('/api/agency/release/pack', packBody({ gates: RED_GATES }));
  assert.equal(broken.status, 201);
  const pack = broken.json.pack as Record<string, unknown>;
  const gateReport = pack.gateReport as { readyForDelivery: boolean; blockers: string[] };
  assert.equal(gateReport.readyForDelivery, false);
  assert.ok(gateReport.blockers.some((item) => item.includes('unit_tests')));

  const signoff = await post('/api/agency/release/signoff', {
    pack,
    decision: 'approved',
    approvedBy: 'delivery-owner',
  });
  assert.equal(signoff.status, 422);
  assert.equal(errorOf(signoff).code, 'SIGNOFF_BLOCKED');
});

test('release: a green pack signs off exactly once', async () => {
  // A different version is a different release identity, so this pack is a
  // new record rather than a conflicting rebuild of the red one above.
  const built = await post('/api/agency/release/pack', packBody({ version: '1.1.0' }));
  assert.equal(built.status, 201);
  const pack = built.json.pack as Record<string, unknown>;
  assert.equal((pack.gateReport as { readyForDelivery: boolean }).readyForDelivery, true);

  const approved = await post('/api/agency/release/signoff', {
    pack,
    decision: 'approved',
    approvedBy: 'delivery-owner',
    role: 'CTO',
    at: AT,
  });
  assert.equal(approved.status, 200);
  assert.equal(((approved.json.pack as Record<string, unknown>).signOff as Record<string, unknown>).decision, 'approved');

  const again = await post('/api/agency/release/signoff', {
    pack: approved.json.pack,
    decision: 'approved',
    approvedBy: 'someone-else',
  });
  assert.equal(again.status, 422);
  assert.equal(errorOf(again).code, 'ALREADY_SIGNED');
});

test('release: packs are persisted, listed and re-signed by id', async () => {
  const list = await get('/api/agency/release/packs');
  assert.equal(list.status, 200);
  const packs = list.json.packs as Record<string, unknown>[];
  assert.equal(packs.length, 2, 'the red and the green pack must both be stored');
  const green = packs.find((item) => item.version === '1.1.0');
  assert.ok(green, 'the signed pack must be listed');
  assert.equal(((green.signOff as Record<string, unknown>).decision), 'approved');

  const detail = await get(`/api/agency/release/packs/${String(green.id)}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.json.pack, green);

  const missing = await get('/api/agency/release/packs/rel-0000000000000000');
  assert.equal(missing.status, 404);
  assert.equal(errorOf(missing).code, 'NOT_FOUND');

  // Rebuilding the same release with *different* evidence must conflict
  // rather than overwrite what was already handed over.
  const conflict = await post('/api/agency/release/pack', packBody({ version: '1.1.0', limitations: [] }));
  assert.equal(conflict.status, 409);
  assert.equal(errorOf(conflict).code, 'DUPLICATE_ID');

  // Replaying the identical (unsigned) build is idempotent: content matches,
  // only the build timestamp differs, so the stored pack comes back.
  const replay = await post('/api/agency/release/pack', packBody({ gates: RED_GATES }));
  assert.equal(replay.status, 200);
  const red = packs.find((item) => item.version === '1.0.0');
  assert.ok(red, 'the red pack must be listed');
  assert.equal((replay.json.pack as Record<string, unknown>).id, red.id);

  // A release that was already signed can never be rebuilt over.
  const rebuildSigned = await post('/api/agency/release/pack', packBody({ version: '1.1.0' }));
  assert.equal(rebuildSigned.status, 409);
  assert.equal(errorOf(rebuildSigned).code, 'DUPLICATE_ID');

  // A sign-off addressed by id works without sending the whole pack back.
  const signedAgain = await post('/api/agency/release/signoff', {
    packId: green.id,
    decision: 'approved',
    approvedBy: 'someone-else',
  });
  assert.equal(signedAgain.status, 422);
  assert.equal(errorOf(signedAgain).code, 'ALREADY_SIGNED');

  const unknownId = await post('/api/agency/release/signoff', {
    packId: 'rel-0000000000000000',
    decision: 'approved',
    approvedBy: 'someone-else',
  });
  assert.equal(unknownId.status, 404);
  assert.equal(errorOf(unknownId).code, 'NOT_FOUND');
});

/* --------------------------------- layer 3 -------------------------------- */

test('ledger: client, project and change-request lifecycle is enforced', async () => {
  const client = await post('/api/agency/clients', {
    name: 'Northwind Trading',
    email: 'billing@northwind.test',
    country: 'EG',
    at: AT,
  });
  assert.equal(client.status, 201);
  const clientId = (client.json.client as Record<string, unknown>).id as string;

  const duplicate = await post('/api/agency/clients', { name: 'Northwind Trading' });
  assert.equal(duplicate.status, 400);
  assert.equal(errorOf(duplicate).code, 'DUPLICATE_ID');

  const project = await post('/api/agency/projects', {
    clientId,
    title: 'Warehouse portal',
    currency: 'USD',
    contractedAmount: 5000,
    planId: 'plan-web-saas-rbac',
    scopeRef: 'genesis-omega/intake/v1#scope-1',
    contractTicketIds: ['v6-001', 'v6-002'],
    at: AT,
  });
  assert.equal(project.status, 201);
  const projectId = (project.json.project as Record<string, unknown>).id as string;

  const illegalJump = await post(`/api/agency/projects/${projectId}/advance`, { status: 'delivered', at: AT });
  assert.equal(illegalJump.status, 422);
  assert.equal(errorOf(illegalJump).code, 'INVALID_TRANSITION');

  const unknownProject = await post('/api/agency/projects/cli-9999/advance', { status: 'closed' });
  assert.equal(unknownProject.status, 404);
  assert.equal(errorOf(unknownProject).code, 'NOT_FOUND');

  const advance = await post(`/api/agency/projects/${projectId}/advance`, { status: 'in_delivery', at: AT });
  assert.equal(advance.status, 200);

  const changeRequest = await post('/api/agency/change-requests', {
    projectId,
    title: 'Add barcode scanning',
    description: 'Scan stock barcodes with the device camera during the offline count.',
    estimatedHours: 16,
    amount: 800,
    at: AT,
  });
  assert.equal(changeRequest.status, 201);
  const changeRequestId = (changeRequest.json.changeRequest as Record<string, unknown>).id as string;

  const outsideContract = await post(`/api/agency/change-requests/${changeRequestId}/link`, {
    ticketIds: ['v6-999'],
  });
  assert.equal(outsideContract.status, 422);
  assert.equal(errorOf(outsideContract).code, 'OUT_OF_CONTRACT');

  const linked = await post(`/api/agency/change-requests/${changeRequestId}/link`, {
    ticketIds: ['v6-001'],
  });
  assert.equal(linked.status, 200);
  assert.deepEqual(
    (linked.json.changeRequest as Record<string, unknown>).linkedTicketIds,
    ['v6-001'],
    'the change request must point at the contracted v6 ticket',
  );

  const relink = await post(`/api/agency/change-requests/${changeRequestId}/link`, { ticketIds: ['v6-002'] });
  assert.equal(relink.status, 422);
  assert.equal(errorOf(relink).code, 'INVALID_TRANSITION');

  const decided = await post(`/api/agency/change-requests/${changeRequestId}/decide`, {
    decision: 'accepted',
    reason: 'Fits the contracted offline scope and the remaining budget.',
    at: AT,
  });
  assert.equal(decided.status, 200);
  assert.equal((decided.json.changeRequest as Record<string, unknown>).status, 'accepted');
});

test('ledger: invoices walk draft → sent → paid and export to CSV/Markdown', async () => {
  const created = await post('/api/agency/invoices', {
    projectId: 'prj-0001',
    lines: [{ description: 'Delivery milestone 1', quantity: 1, unitAmount: 2500 }],
    issueDate: '2026-12-19',
    dueDate: '2027-01-18',
    at: AT,
  });
  assert.equal(created.status, 201);
  const invoice = created.json.invoice as Record<string, unknown>;
  const invoiceId = invoice.id as string;
  assert.equal(invoice.total, 2500);
  assert.equal(invoice.status, 'draft');

  const skip = await post(`/api/agency/invoices/${invoiceId}/status`, { status: 'paid', at: AT });
  assert.equal(skip.status, 422);
  assert.equal(errorOf(skip).code, 'INVALID_TRANSITION');

  const sent = await post(`/api/agency/invoices/${invoiceId}/status`, { status: 'sent', at: AT });
  assert.equal(sent.status, 200);
  const paid = await post(`/api/agency/invoices/${invoiceId}/status`, { status: 'paid', at: AT });
  assert.equal(paid.status, 200);
  assert.equal((paid.json.invoice as Record<string, unknown>).status, 'paid');

  const csv = await get('/api/agency/invoices/export.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.text, /invoice_number,client_id,project_id/);
  assert.ok(csv.text.includes(invoice.number as string), 'the export must contain the issued invoice');

  const ledger = await get('/api/agency/ledger');
  assert.equal(ledger.status, 200);
  assert.equal((ledger.json.state as Record<string, unknown>).contract, 'genesis-omega/billing-ledger/v1');

  const markdown = await get('/api/agency/ledger.md');
  assert.equal(markdown.status, 200);
  assert.ok(markdown.text.includes(invoice.number as string));
});

test('ip-check: a client delivery carrying a system template is refused', async () => {
  const leaked = await post('/api/agency/ip-check', {
    clientFiles: ['src/app.tsx', 'templates/system/blueprint.ts'],
    systemTemplateFiles: ['templates/system/blueprint.ts'],
  });
  assert.equal(leaked.status, 422);
  assert.equal(errorOf(leaked).code, 'IP_VIOLATION');

  const clean = await post('/api/agency/ip-check', {
    clientName: 'Northwind Trading',
    projectName: 'Warehouse portal',
    license: 'assignment',
    clientFiles: ['src/app.tsx', 'README.md'],
    systemTemplateFiles: ['templates/system/blueprint.ts'],
  });
  assert.equal(clean.status, 200);
  assert.deepEqual(clean.json.clientFiles, ['src/app.tsx', 'README.md']);
  assert.ok(String(clean.json.clauseMarkdown).length > 0, 'the clause must spell out ownership transfer');
});

/* --------------------------------- layer 4 -------------------------------- */

test('support: tickets bind to the delivered commit and follow the SLA transitions', async () => {
  const opened = await post('/api/agency/support/tickets', {
    projectId: 'prj-0001',
    releasedVersion: '1.0.0',
    deliveredCommit: '346cf00',
    severity: 'sev1',
    description: 'Offline sync drops counts when the device wakes from sleep.',
    openedAt: AT,
  });
  assert.equal(opened.status, 201);
  const ticket = opened.json.ticket as Record<string, unknown>;
  assert.equal(ticket.id, 'sup-0001');
  assert.equal(String(ticket.slaDueAt).slice(0, 10), '2026-12-19', 'sev1 must be due within 4 hours');

  const filtered = await get('/api/agency/support/tickets?commit=346cf00');
  assert.equal(filtered.status, 200);
  assert.equal((filtered.json.tickets as unknown[]).length, 1);
  const unrelated = await get('/api/agency/support/tickets?commit=deadbee');
  assert.equal((unrelated.json.tickets as unknown[]).length, 0);

  const illegal = await post('/api/agency/support/tickets/sup-0001/transition', {
    status: 'closed',
    note: 'Closed without verification.',
    resolution: 'No fix was shipped to the client.',
    at: AT,
  });
  assert.equal(illegal.status, 422);
  assert.equal(errorOf(illegal).code, 'INVALID_TRANSITION');

  const missing = await post('/api/agency/support/tickets/sup-9999/transition', {
    status: 'investigating',
    note: 'Looking into it now.',
  });
  assert.equal(missing.status, 404);
  assert.equal(errorOf(missing).code, 'NOT_FOUND');

  for (const [status, note] of [
    ['investigating', 'Reproduced on a sleeping device.'],
    ['fixed', 'Flush the queue on wake.'],
    ['verified', 'Verified against the delivered commit.'],
    ['closed', 'Closed after client confirmation.'],
  ] as const) {
    const step = await post('/api/agency/support/tickets/sup-0001/transition', {
      status,
      note,
      ...(status === 'closed' ? { resolution: 'Sync queue is flushed on wake; verified on device.' } : {}),
      at: AT,
    });
    assert.equal(step.status, 200, `${status} must be reachable`);
    assert.equal((step.json.ticket as Record<string, unknown>).status, status);
  }

  const list = await get('/api/agency/support/tickets');
  assert.equal((list.json.tickets as unknown[]).length, 1);
  assert.ok(String(list.json.markdown).includes('sup-0001'));
});

test('persistence: a second server over the same data directory reads every record back', async () => {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerAgencyRoutes(app, {
    ledgerPath: path.join(dataDir, 'agency-ledger.json'),
    projectRoot: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  try {
    const intakes = (await (await fetch(`${base}/api/agency/intake`)).json()) as { intakes: unknown[] };
    assert.equal(intakes.intakes.length, 1, 'the stored intake must be readable by a fresh server');

    const packs = (await (await fetch(`${base}/api/agency/release/packs`)).json()) as { packs: unknown[] };
    assert.equal(packs.packs.length, 2, 'both stored packs must be readable by a fresh server');

    const tickets = (await (await fetch(`${base}/api/agency/support/tickets`)).json()) as {
      tickets: Record<string, unknown>[];
    };
    assert.equal(tickets.tickets.length, 1);
    assert.equal(tickets.tickets[0].id, 'sup-0001');
    assert.equal(tickets.tickets[0].status, 'closed', 'the lifecycle written above must survive');

    const ledger = (await (await fetch(`${base}/api/agency/ledger`)).json()) as {
      state: { clients: unknown[]; projects: unknown[] };
    };
    assert.ok(ledger.state.clients.length >= 1, 'ledger records must survive too');

    // Numbering continues from what is stored, not from a process-local counter.
    const opened = await fetch(`${base}/api/agency/support/tickets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        projectId: 'prj-0002',
        releasedVersion: '1.1.0',
        deliveredCommit: '346cf00',
        severity: 'sev3',
        description: 'Weekly export shows stale totals after the upgrade.',
        openedAt: AT,
      }),
    });
    assert.equal(opened.status, 201);
    const ticket = ((await opened.json()) as { ticket: Record<string, unknown> }).ticket;
    assert.equal(ticket.id, 'sup-0002', 'the next ticket number must come from the stored ids');
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

test('ci-closure: reports OPEN without green runs and CLOSED with them', async () => {
  const history = ['aaaaaa1', '346cf00', 'bbbbbbb'];
  const threatModelDoc = `# Threat model\n\n${READ_GAP_MARKER}\nThe read gap after 346cf00 is documented here.`;

  const open = await post('/api/agency/ci-closure', { commitHistory: history, runs: [], threatModelDoc });
  assert.equal(open.status, 200);
  const openReport = open.json.report as { closed: boolean; blockers: string[] };
  assert.equal(openReport.closed, false);
  assert.ok(openReport.blockers.some((item) => item.includes('verify-macos-sandbox')));

  const closed = await post('/api/agency/ci-closure', {
    commitHistory: history,
    threatModelDoc,
    runs: [
      { job: 'verify', commit: '346cf00', conclusion: 'success', runId: '9001' },
      { job: 'verify-macos-sandbox', commit: 'bbbbbbb', conclusion: 'success', runId: '9002' },
    ],
  });
  assert.equal(closed.status, 200);
  assert.equal((closed.json.report as { closed: boolean }).closed, true);

  const malformed = await post('/api/agency/ci-closure', {
    commitHistory: history,
    threatModelDoc,
    runs: [{ job: 'deploy', commit: '346cf00', conclusion: 'success' }],
  });
  assert.equal(malformed.status, 400);
  assert.equal(errorOf(malformed).code, 'INVALID_INPUT');
});

test('surface: every mutation lands in the audit trail', async () => {
  for (const action of [
    'agency.intake:',
    'agency.release_pack:',
    'agency.release_signoff:',
    'agency.client_register:',
    'agency.project_register:',
    'agency.change_request:',
    'agency.invoice_create:',
    'agency.invoice_status:',
    'agency.ip_check:',
    'agency.support_open:',
    'agency.support_transition:',
    'agency.ci_closure:',
  ]) {
    assert.ok(
      auditLog.some((entry) => entry.startsWith(action)),
      `audit must record ${action} (got: ${auditLog.join(', ')})`,
    );
  }
});
