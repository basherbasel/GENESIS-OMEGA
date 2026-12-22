/**
 * Unit tests for the support desk (operations layer 4 of 4).
 *
 * Focus: welding every post-delivery report to the exact delivered commit,
 * fail-closed lifecycle transitions and SLA arithmetic.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  openSupportTicket,
  slaBreached,
  supportDeskToJson,
  supportDeskToMarkdown,
  supportMetrics,
  SUPPORT_SLA_HOURS,
  SupportError,
  ticketsForCommit,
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

function expectSupportError(code: SupportError['code'], run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof SupportError, `expected SupportError, got ${String(error)}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected SupportError ${code} but nothing was thrown`);
}

function at(iso: string): string {
  return iso;
}

test('a ticket is welded to the delivered version and commit with an SLA clock', () => {
  const ticket = open();
  assert.equal(ticket.id, 'sup-0001');
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.releasedVersion, '1.0.0');
  assert.equal(ticket.deliveredCommit, '346cf00');
  assert.equal(ticket.events.length, 1);

  const expectedDue = new Date(Date.parse(OPENED_AT) + SUPPORT_SLA_HOURS.sev1 * 3_600_000).toISOString();
  assert.equal(ticket.slaDueAt, expectedDue);
  assert.equal(SUPPORT_SLA_HOURS.sev1, 4);
  assert.ok(SUPPORT_SLA_HOURS.sev4 > SUPPORT_SLA_HOURS.sev1);
});

test('reports without a real delivered commit or with an unknown severity fail closed', () => {
  expectSupportError('INVALID_INPUT', () => open({ deliveredCommit: 'latest' }));
  expectSupportError('INVALID_INPUT', () => open({ deliveredCommit: '' }));
  expectSupportError('INVALID_INPUT', () => open({ deliveredCommit: 'zzzzzzz' }));
  expectSupportError('INVALID_INPUT', () => open({ releasedVersion: '  ' }));
  expectSupportError('INVALID_INPUT', () => open({ projectId: '' }));
  expectSupportError('INVALID_INPUT', () => open({ description: 'too short' }));
  expectSupportError('INVALID_INPUT', () => open({ ticketNumber: 0 }));
  expectSupportError('INVALID_INPUT', () => open({ openedAt: 'yesterday' }));
  expectSupportError('UNKNOWN_SEVERITY', () => open({ severity: 'sev0' as 'sev1' }));
});

test('the lifecycle only walks the documented path and demands a resolution', () => {
  const ticket = open();
  expectSupportError('INVALID_TRANSITION', () => transitionSupportTicket(ticket, 'closed', { at: OPENED_AT, note: 'closing immediately' }));
  expectSupportError('INVALID_INPUT', () =>
    transitionSupportTicket(ticket, 'investigating', { at: OPENED_AT, note: 'ok' }),
  );

  const investigating = transitionSupportTicket(ticket, 'investigating', {
    at: OPENED_AT,
    note: 'Reproduced on the delivered commit',
  });
  assert.equal(investigating.status, 'investigating');
  assert.equal(investigating.events.length, 2);

  const fixed = transitionSupportTicket(investigating, 'fixed', { at: OPENED_AT, note: 'Patch prepared and verified locally' });
  const verified = transitionSupportTicket(fixed, 'verified', { at: OPENED_AT, note: 'Re-tested against 1.0.0' });

  expectSupportError('INVALID_INPUT', () => transitionSupportTicket(verified, 'closed', { at: OPENED_AT, note: 'closing now' }));
  const closed = transitionSupportTicket(verified, 'closed', {
    at: OPENED_AT,
    note: 'Client confirmed the fix',
    resolution: 'Guarded the CSV export against a null stock cursor.',
  });
  assert.equal(closed.status, 'closed');
  assert.ok(closed.resolution?.includes('CSV export'));
  assert.equal(closed.resolvedAt, OPENED_AT);

  expectSupportError('INVALID_TRANSITION', () =>
    transitionSupportTicket(closed, 'investigating', { at: OPENED_AT, note: 'reopen without a reason' }),
  );
});

test('SLA breach is computed from recorded timestamps and stops when resolved', () => {
  const ticket = open({ severity: 'sev2' });
  const due = Date.parse(ticket.slaDueAt);
  assert.equal(ticket.slaDueAt, new Date(Date.parse(OPENED_AT) + 24 * 3_600_000).toISOString());

  assert.equal(slaBreached(ticket, new Date(due - 1).toISOString()), false);
  assert.equal(slaBreached(ticket, new Date(due + 1).toISOString()), true);

  const investigating = transitionSupportTicket(ticket, 'investigating', { at: OPENED_AT, note: 'Picking this up now' });
  assert.equal(slaBreached(investigating, new Date(due + 1).toISOString()), true);

  const rejected = transitionSupportTicket(investigating, 'rejected', {
    at: OPENED_AT,
    note: 'Not reproducible on the delivered build',
    resolution: 'Cannot reproduce on 1.0.0; closed with client agreement.',
  });
  assert.equal(slaBreached(rejected, new Date(due + 86_400_000).toISOString()), false);
});

test('metrics and commit lookup describe the actual ticket set', () => {
  const tickets: SupportTicket[] = [
    open(),
    open({ ticketNumber: 2, severity: 'sev3', deliveredCommit: '31aa91d', description: 'Documentation typo in the delivered runbook steps.' }),
    open({ ticketNumber: 3, severity: 'sev4', deliveredCommit: 'a1b2c3d', description: 'Cosmetic spacing issue on the delivered dashboard view.' }),
  ];
  tickets[2] = transitionSupportTicket(tickets[2], 'investigating', { at: OPENED_AT, note: 'Looking into it' });

  const metrics = supportMetrics(tickets, '2026-12-19T23:00:00.000Z');
  assert.equal(metrics.total, 3);
  assert.equal(metrics.open, 2);
  assert.equal(metrics.investigating, 1);
  assert.equal(metrics.resolved, 0);
  assert.equal(metrics.breached, 1, 'only the sev1 opened at 09:00 is past its 4h SLA');
  assert.deepEqual(metrics.bySeverity, { sev1: 1, sev2: 0, sev3: 1, sev4: 1 });

  assert.equal(ticketsForCommit(tickets, '346cf00').length, 1);
  assert.equal(ticketsForCommit(tickets, '31aa91d').length, 1);
  assert.deepEqual(ticketsForCommit(tickets, 'deadbee'), []);
  expectSupportError('INVALID_INPUT', () => ticketsForCommit(tickets, 'HEAD'));

  const json = JSON.parse(supportDeskToJson(tickets)) as { contract: string; tickets: SupportTicket[] };
  assert.equal(json.contract, 'genesis-omega/support-tickets/v1');
  assert.equal(json.tickets.length, 3);

  const markdown = supportDeskToMarkdown(tickets, '2026-12-19T23:00:00.000Z');
  assert.ok(markdown.includes('## Tickets'));
  assert.ok(markdown.includes('## SLA targets'));
  assert.ok(markdown.includes('BREACHED'));
  assert.ok(markdown.includes('within SLA'));
});

test('an empty desk renders an explicit empty table rather than crashing', () => {
  const metrics = supportMetrics([], '2026-12-19T23:00:00.000Z');
  assert.equal(metrics.total, 0);
  assert.equal(metrics.breached, 0);
  const markdown = supportDeskToMarkdown([], at('2026-12-19T23:00:00.000Z'));
  assert.ok(markdown.includes('| — | — | — | — | — | — | — |'));
});
