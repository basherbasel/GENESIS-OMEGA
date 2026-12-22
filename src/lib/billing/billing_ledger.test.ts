/**
 * Unit tests for the Change Requests & Billing Ledger (commercial layer 3 of 4).
 *
 * Focus: contract-bound change requests, fail-closed invoice transitions,
 * accounting exports, client/system-template IP separation and corrupt-ledger
 * rejection.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  assertClientFilesSeparation,
  buildIpClauseMarkdown,
  createInvoice,
  decideChangeRequest,
  exportInvoicesCsv,
  exportLedgerMarkdown,
  invoiceTotal,
  linkChangeRequestTickets,
  markChangeRequestDelivered,
  registerClient,
  registerProject,
  raiseChangeRequest,
  setInvoiceStatus,
  advanceProject,
  LedgerError,
} from './billing_ledger';
import { createEmptyLedger, createFileLedgerStore, createMemoryLedgerStore, parseLedgerState, type LedgerState } from './ledger_store';

const AT = '2026-12-19T12:00:00.000Z';

function seededStore() {
  const store = createMemoryLedgerStore();
  const client = registerClient(store, { name: 'Northwind Trading', email: 'ap@northwind.example', country: 'EG', at: AT });
  const project = registerProject(store, {
    clientId: client.id,
    title: 'Warehouse Portal',
    currency: 'USD',
    contractedAmount: 5_986,
    planId: 'plan-bafc6f607e58adca',
    scopeRef: 'scope-ba11c4e66162b2b6',
    contractTicketIds: ['T1.1', 'T2.1', 'T3.1', 'T4.1'],
    at: AT,
  });
  return { store, client, project };
}

function expectLedgerError(code: LedgerError['code'], run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof LedgerError, `expected LedgerError, got ${String(error)}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected LedgerError ${code} but nothing was thrown`);
}

test('clients and projects register with contract tickets and guarded duplicates', () => {
  const { store, client, project } = seededStore();
  assert.equal(client.id, 'cli-0001');
  assert.equal(project.clientId, client.id);
  assert.equal(project.status, 'contracted');
  assert.deepEqual(project.contractTicketIds, ['T1.1', 'T2.1', 'T3.1', 'T4.1']);

  expectLedgerError('DUPLICATE_ID', () => registerClient(store, { name: 'northwind trading', at: AT }));
  expectLedgerError('INVALID_INPUT', () => registerClient(store, { name: 'Bad Email', email: 'not-an-email', at: AT }));
  expectLedgerError('NOT_FOUND', () =>
    registerProject(store, {
      clientId: 'cli-9999',
      title: 'Orphan',
      currency: 'USD',
      contractedAmount: 100,
      planId: 'plan-x',
      scopeRef: 'scope-x',
      contractTicketIds: ['T1.1'],
      at: AT,
    }),
  );
  expectLedgerError('INVALID_INPUT', () =>
    registerProject(store, {
      clientId: client.id,
      title: 'No tickets',
      currency: 'USD',
      contractedAmount: 100,
      planId: 'plan-x',
      scopeRef: 'scope-x',
      contractTicketIds: [],
      at: AT,
    }),
  );
});

test('project stages advance only along the allowed path', () => {
  const { store, project } = seededStore();
  expectLedgerError('INVALID_TRANSITION', () => advanceProject(store, project.id, 'delivered', { at: AT }));

  advanceProject(store, project.id, 'in_delivery', { at: AT });
  expectLedgerError('INVALID_INPUT', () => advanceProject(store, project.id, 'delivered', { at: AT }));
  expectLedgerError('INVALID_TRANSITION', () => advanceProject(store, project.id, 'scoping', { at: AT }));

  const delivered = advanceProject(store, project.id, 'delivered', { deliveredCommit: '346cf00', at: AT });
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.deliveredCommit, '346cf00');

  const closed = advanceProject(store, project.id, 'closed', { at: AT });
  assert.equal(closed.status, 'closed');
  expectLedgerError('INVALID_TRANSITION', () => advanceProject(store, project.id, 'in_delivery', { at: AT }));
});

test('change requests link to in-contract tickets or fail closed as out of contract', () => {
  const { store, project } = seededStore();
  const change = raiseChangeRequest(store, {
    projectId: project.id,
    title: 'Add CSV export',
    description: 'Client asks for a CSV export of stock movements on top of the agreed scope.',
    estimatedHours: 6,
    amount: 320,
    at: AT,
  });
  assert.equal(change.status, 'proposed');
  assert.equal(change.currency, project.currency);
  assert.deepEqual(change.linkedTicketIds, []);

  expectLedgerError('OUT_OF_CONTRACT', () => linkChangeRequestTickets(store, change.id, ['T9.9']));
  expectLedgerError('INVALID_INPUT', () => linkChangeRequestTickets(store, change.id, []));

  const linked = linkChangeRequestTickets(store, change.id, ['T3.1']);
  assert.deepEqual(linked.linkedTicketIds, ['T3.1']);
  expectLedgerError('INVALID_TRANSITION', () => linkChangeRequestTickets(store, change.id, ['T4.1']));

  // Accepting a change with no in-contract ticket is impossible.
  const unlinked = raiseChangeRequest(store, {
    projectId: project.id,
    title: 'Out of contract ask',
    description: 'A request that maps onto no contracted v6 ticket at all.',
    estimatedHours: 4,
    amount: 200,
    at: AT,
  });
  expectLedgerError('OUT_OF_CONTRACT', () => decideChangeRequest(store, unlinked.id, 'accepted', 'agreed', { at: AT }));
  expectLedgerError('INVALID_INPUT', () => decideChangeRequest(store, unlinked.id, 'rejected', '', { at: AT }));

  const rejected = decideChangeRequest(store, unlinked.id, 'rejected', 'outside the signed scope; quoted separately', { at: AT });
  assert.equal(rejected.status, 'rejected');
  expectLedgerError('INVALID_TRANSITION', () => decideChangeRequest(store, unlinked.id, 'accepted', 'change of mind', { at: AT }));

  const accepted = decideChangeRequest(store, change.id, 'accepted', 'priced and approved', { at: AT });
  assert.equal(accepted.status, 'accepted');
  const delivered = markChangeRequestDelivered(store, change.id, { at: AT });
  assert.equal(delivered.status, 'delivered');
});

test('invoices price lines, reject impossible dates and never skip their lifecycle', () => {
  const { store, project } = seededStore();
  assert.equal(
    invoiceTotal([
      { description: 'M1', quantity: 1, unitAmount: 1_197 },
      { description: 'M2', quantity: 2, unitAmount: 1_047.5 },
    ]),
    3_292,
  );

  const invoice = createInvoice(store, {
    projectId: project.id,
    lines: [{ description: 'Phase 1 — foundation', quantity: 1, unitAmount: 1_197 }],
    issueDate: '2026-12-19',
    dueDate: '2027-01-18',
    at: AT,
  });
  assert.equal(invoice.number, 'INV-0001');
  assert.equal(invoice.status, 'draft');
  assert.equal(invoice.total, 1_197);
  assert.equal(invoice.currency, project.currency);

  expectLedgerError('INVALID_INPUT', () =>
    createInvoice(store, {
      projectId: project.id,
      lines: [{ description: 'Bad dates', quantity: 1, unitAmount: 100 }],
      issueDate: '2027-01-18',
      dueDate: '2026-12-19',
      at: AT,
    }),
  );
  expectLedgerError('INVALID_INPUT', () =>
    createInvoice(store, {
      projectId: project.id,
      lines: [{ description: 'Free', quantity: 1, unitAmount: 0 }],
      issueDate: '2026-12-19',
      dueDate: '2027-01-18',
      at: AT,
    }),
  );
  expectLedgerError('NOT_FOUND', () =>
    createInvoice(store, {
      projectId: 'prj-9999',
      lines: [{ description: 'x', quantity: 1, unitAmount: 100 }],
      issueDate: '2026-12-19',
      dueDate: '2027-01-18',
      at: AT,
    }),
  );

  expectLedgerError('INVALID_TRANSITION', () => setInvoiceStatus(store, invoice.id, 'paid', { at: AT }));
  expectLedgerError('INVALID_INPUT', () => setInvoiceStatus(store, invoice.id, 'archived' as 'paid', { at: AT }));

  const sent = setInvoiceStatus(store, invoice.id, 'sent', { at: AT });
  assert.equal(sent.status, 'sent');
  const disputed = setInvoiceStatus(store, invoice.id, 'disputed', { at: AT });
  assert.equal(disputed.status, 'disputed');
  const paid = setInvoiceStatus(store, invoice.id, 'paid', { at: AT });
  assert.equal(paid.status, 'paid');
  expectLedgerError('INVALID_TRANSITION', () => setInvoiceStatus(store, invoice.id, 'sent', { at: AT }));
});

test('accounting exports produce CSV and Markdown a finance team can read', () => {
  const { store } = seededStore();
  const project = store.load().projects[0];
  createInvoice(store, {
    projectId: project.id,
    lines: [{ description: 'Milestone M1, "foundation"', quantity: 1, unitAmount: 1_197 }],
    issueDate: '2026-12-19',
    dueDate: '2027-01-18',
    at: AT,
  });

  const state = store.load();
  const csv = exportInvoicesCsv(state);
  const lines = csv.split('\n');
  assert.equal(
    lines[0],
    'invoice_number,client_id,project_id,status,currency,issue_date,due_date,total,line_items',
  );
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('"INV-0001"'));
  assert.ok(lines[1].includes('"Milestone M1, ""foundation"" x1 @1197"'), 'quotes must be escaped');

  const markdown = exportLedgerMarkdown(state);
  for (const section of [
    '## Clients',
    '## Projects',
    '## Change Requests',
    '## Invoices',
    '### Summary by status',
  ]) {
    assert.ok(markdown.includes(section), `missing section ${section}`);
  }
  assert.ok(markdown.includes('cli-0001'));
  assert.ok(markdown.includes('**draft**: 1 invoice(s), 1197 USD'));
});

test('client deliveries may never contain system template files', () => {
  const systemTemplates = ['blueprints/web_saas.ts', 'templates/manifest.json'];

  const clean = assertClientFilesSeparation({
    clientFiles: ['src/server.ts', 'README.md'],
    systemTemplateFiles: systemTemplates,
  });
  assert.deepEqual(clean.clientFiles, ['src/server.ts', 'README.md']);
  assert.deepEqual(clean.reservedSystemFiles, ['blueprints/web_saas.ts', 'templates/manifest.json']);

  expectLedgerError('IP_VIOLATION', () =>
    assertClientFilesSeparation({
      clientFiles: ['src/server.ts', 'templates/manifest.json'],
      systemTemplateFiles: systemTemplates,
    }),
  );
  expectLedgerError('INVALID_INPUT', () =>
    assertClientFilesSeparation({ clientFiles: ['../escape.ts'], systemTemplateFiles: systemTemplates }),
  );
  expectLedgerError('INVALID_INPUT', () =>
    assertClientFilesSeparation({ clientFiles: ['a.ts', 'a.ts'], systemTemplateFiles: systemTemplates }),
  );

  const clause = buildIpClauseMarkdown({
    clientName: 'Northwind Trading',
    projectName: 'Warehouse Portal',
    license: 'licence_only',
    systemTemplateCount: systemTemplates.length,
  });
  assert.ok(clause.includes('ownership is not transferred'));
  assert.ok(clause.includes('2 system template/blueprint file(s)'));
  assert.ok(
    buildIpClauseMarkdown({
      clientName: 'A',
      projectName: 'B',
      license: 'assignment',
      systemTemplateCount: 0,
    }).includes('transfers to the client'),
  );
});

test('a corrupt or foreign ledger fails closed instead of returning partial data', () => {
  const empty = createEmptyLedger();
  assert.equal(parseLedgerState(JSON.parse(JSON.stringify(empty))).clients.length, 0);

  expectLedgerError('CORRUPT_LEDGER', () => parseLedgerState(null));
  expectLedgerError('CORRUPT_LEDGER', () => parseLedgerState({ ...empty, contract: 'other/v1' }));
  expectLedgerError('CORRUPT_LEDGER', () => parseLedgerState({ ...empty, counters: { ...empty.counters, client: -1 } }));
  expectLedgerError('CORRUPT_LEDGER', () =>
    parseLedgerState({
      ...empty,
      clients: [{ id: 'cli-0001', name: 'A', email: '', country: '', createdAt: 'yesterday' }],
    }),
  );
  expectLedgerError('CORRUPT_LEDGER', () =>
    parseLedgerState({
      ...empty,
      clients: [
        { id: 'cli-0001', name: 'A', email: '', country: '', createdAt: AT },
        { id: 'cli-0001', name: 'B', email: '', country: '', createdAt: AT },
      ],
    }),
  );
  expectLedgerError('CORRUPT_LEDGER', () =>
    parseLedgerState({
      ...empty,
      projects: [
        {
          id: 'prj-0001',
          clientId: 'cli-9999',
          title: 'Orphan',
          status: 'lead',
          currency: 'USD',
          contractedAmount: 1,
          planId: 'p',
          scopeRef: 's',
          contractTicketIds: ['T1.1'],
          createdAt: AT,
          updatedAt: AT,
        },
      ],
    }),
  );
});

test('the file-backed store round-trips atomically and rejects damaged files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-ledger-'));
  const file = path.join(dir, 'ledger.json');
  try {
    const store = createFileLedgerStore(file);
    assert.equal(store.load().clients.length, 0, 'a missing file starts empty');

    const { store: memory, client } = seededStore();
    store.save(memory.load());
    assert.equal(store.load().clients[0].id, client.id);
    assert.ok(!fs.existsSync(`${file}.tmp`), 'temporary file must be renamed away');

    fs.writeFileSync(file, '{ not json', 'utf8');
    expectLedgerError('CORRUPT_LEDGER', () => store.load());
    const foreign = { ...createEmptyLedger(), contract: 'other/v1' } as unknown as LedgerState;
    expectLedgerError('CORRUPT_LEDGER', () => createFileLedgerStore(file).save(foreign));
    expectLedgerError('INVALID_INPUT', () => createFileLedgerStore('relative/path.json'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 20 });
  }
});
