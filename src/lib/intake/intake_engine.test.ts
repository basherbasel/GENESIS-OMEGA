/**
 * Unit tests for the Intake & Proposal Engine (commercial layer 1 of 4).
 *
 * Focus: fail-closed rejection of empty or behaviourally contradictory client
 * requests, and the v6 ceilings every produced ticket plan must respect.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  IntakeError,
  intakeToJson,
  intakeToMarkdown,
  MIN_BRIEF_CHARS,
  runIntake,
  V6_TICKET_BOUNDS,
  type IntakeRequest,
} from './intake_engine';

const BLUEPRINT_ID = 'web-saas-rbac';

function baseRequest(overrides: Partial<IntakeRequest> = {}): IntakeRequest {
  return {
    clientName: 'Northwind Trading',
    projectTitle: 'Warehouse portal with offline stock counting',
    rawBrief:
      'We need a warehouse portal where field staff can count stock while offline and later sync ' +
      'the counts. Managers need RBAC logins, an audit trail of every stock adjustment, a ' +
      'responsive dashboard and an exportable report. Data lives in SQLite with parameterized ' +
      'queries and every route must be explicitly validated before use.',
    blueprintId: BLUEPRINT_ID,
    currency: 'USD',
    urgency: 'standard',
    ...overrides,
  };
}

function expectIntakeError(code: IntakeError['code'], run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof IntakeError, `expected IntakeError, got ${String(error)}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`expected IntakeError ${code} but nothing was thrown`);
}

test('a well-formed brief produces scope, a bounded v6 plan, a proposal and a schedule', () => {
  const result = runIntake(baseRequest());

  assert.equal(result.contract, 'genesis-omega/intake/v1');
  assert.equal(result.blueprintId, BLUEPRINT_ID);
  assert.ok(result.scope.inScope.length > 0, 'scope must include requirements and deliverables');
  assert.ok(result.scope.outOfScope.length > 0, 'scope must declare exclusions');
  assert.equal(result.scope.schema, 'genesis-omega/intake-scope/v1');
  assert.ok(result.proposal.pricing.total > 0);
  assert.ok(result.schedule.milestones.length === 4);

  const scheduleTotal = result.schedule.milestones.reduce((sum, item) => sum + item.amount, 0);
  assert.equal(scheduleTotal, result.proposal.pricing.total, 'milestone amounts must add up to the total');

  let previousEnd = 0;
  for (const milestone of result.schedule.milestones) {
    assert.ok(milestone.startWeek > previousEnd, 'milestone windows must not overlap');
    assert.ok(milestone.endWeek >= milestone.startWeek);
    previousEnd = milestone.endWeek;
  }
  assert.equal(previousEnd, result.schedule.totalWeeks);
});

test('every produced ticket stays inside the documented v6 file and size ceilings', () => {
  const result = runIntake(baseRequest());
  const { plan, bounds, totalPromptChars, totalPromptBytes } = result.plan;

  assert.equal(bounds, V6_TICKET_BOUNDS);
  assert.ok(plan.tickets.length > 0);
  assert.ok(plan.tickets.length <= bounds.maxTickets);
  assert.ok(plan.maxPromptChars <= bounds.maxPromptChars);

  const seen = new Set<string>();
  for (const ticket of plan.tickets) {
    assert.ok(!seen.has(ticket.id), `duplicate ticket id ${ticket.id}`);
    seen.add(ticket.id);
    assert.ok(ticket.files.length >= 1 && ticket.files.length <= bounds.maxFilesPerTicket);
    assert.ok(ticket.prompt.length <= bounds.maxPromptChars);
    assert.ok(ticket.contextChars >= 0);
    for (const file of ticket.files) {
      assert.ok(!file.includes('..'), `parent traversal in ${file}`);
      assert.ok(!file.startsWith('/'), `absolute path in ${file}`);
      assert.ok(!file.includes('\\'), `backslash path in ${file}`);
    }
  }

  assert.equal(
    totalPromptChars,
    plan.tickets.reduce((sum, ticket) => sum + ticket.prompt.length, 0),
  );
  assert.ok(totalPromptBytes >= totalPromptChars, 'UTF-8 bytes must be at least the char count');
});

test('intake is deterministic for identical inputs', () => {
  const first = runIntake(baseRequest());
  const second = runIntake(baseRequest());
  assert.equal(first.id, second.id);
  assert.equal(first.scope.id, second.scope.id);
  assert.equal(first.plan.plan.id, second.plan.plan.id);
  assert.equal(first.proposal.id, second.proposal.id);
  // Only `createdAt` carries wall-clock time; everything else must match byte-for-byte.
  const stripClock = (value: string): string => value.replace(/\*\*Created:\*\* [^\n]+/g, '**Created:** <clock>');
  assert.equal(stripClock(intakeToMarkdown(first)), stripClock(intakeToMarkdown(second)));
});

test('empty and undersized requests fail closed', () => {
  expectIntakeError('EMPTY_REQUEST', () => runIntake(baseRequest({ clientName: '   ' })));
  expectIntakeError('EMPTY_REQUEST', () => runIntake(baseRequest({ projectTitle: '' })));
  expectIntakeError('EMPTY_REQUEST', () => runIntake(baseRequest({ rawBrief: '' })));
  expectIntakeError('EMPTY_REQUEST', () => runIntake(baseRequest({ rawBrief: '   \n\t  ' })));
  expectIntakeError('EMPTY_REQUEST', () =>
    runIntake(baseRequest({ rawBrief: 'too short to be scoped' })),
  );
  assert.ok(MIN_BRIEF_CHARS > 20, 'the minimum brief length must reject short prompts');
});

test('scope listed both as included and excluded is rejected', () => {
  expectIntakeError('CONTRADICTORY_REQUEST', () =>
    runIntake(baseRequest({ inScope: ['Offline stock counting'], outOfScope: ['offline stock counting!'] })),
  );
});

test('mutually exclusive requirements in the brief are rejected', () => {
  expectIntakeError('CONTRADICTORY_REQUEST', () =>
    runIntake(
      baseRequest({
        rawBrief:
          'Build a field survey tool that must work fully offline in rural areas, but it must also ' +
          'be cloud-only and require a constant internet connection for every single operation, ' +
          'with RBAC logins and an audit trail for each change.',
      }),
    ),
  );
});

test('a deadline shorter than the estimate and a budget below the total are rejected', () => {
  expectIntakeError('CONTRADICTORY_REQUEST', () =>
    runIntake(baseRequest({ startDate: '2026-01-05', deliveryDeadline: '2026-01-12' })),
  );
  expectIntakeError('CONTRADICTORY_REQUEST', () =>
    runIntake(baseRequest({ startDate: '2026-01-05', deliveryDeadline: '2026-01-04' })),
  );

  const total = runIntake(baseRequest()).proposal.pricing.total;
  expectIntakeError('CONTRADICTORY_REQUEST', () => runIntake(baseRequest({ budgetCap: total - 1 })));
  // A cap that covers the estimate must be accepted.
  assert.doesNotThrow(() => runIntake(baseRequest({ budgetCap: total })));
});

test('unknown blueprint and malformed commercial inputs fail closed', () => {
  expectIntakeError('UNKNOWN_BLUEPRINT', () => runIntake(baseRequest({ blueprintId: 'does-not-exist' })));
  expectIntakeError('INVALID_INPUT', () => runIntake(baseRequest({ currency: 'EUR' as 'USD' })));
  expectIntakeError('INVALID_INPUT', () => runIntake(baseRequest({ urgency: 'asap' as 'standard' })));
  expectIntakeError('INVALID_INPUT', () => runIntake(baseRequest({ startDate: '05/01/2026' })));
  expectIntakeError('INVALID_INPUT', () => runIntake(baseRequest({ budgetCap: Number.NaN })));
});

test('JSON and Markdown exports are complete and round-trippable', () => {
  const result = runIntake(baseRequest());
  const json = intakeToJson(result);
  const parsed = JSON.parse(json) as typeof result;
  assert.equal(parsed.id, result.id);
  assert.equal(parsed.scope.inScope.length, result.scope.inScope.length);
  assert.equal(parsed.plan.plan.tickets.length, result.plan.plan.tickets.length);

  const markdown = intakeToMarkdown(result);
  for (const section of [
    '## 1. In Scope',
    '## 2. Out of Scope (excluded from the contract)',
    '## 3. Assumptions',
    '## 4. Acceptance Criteria',
    '## 5. v6 Ticket Breakdown (bounded)',
    '## 6. Delivery Schedule',
    '## 7. Commercial Draft',
  ]) {
    assert.ok(markdown.includes(section), `missing section ${section}`);
  }
  assert.ok(markdown.includes(result.plan.plan.tickets[0].id));
  assert.ok(markdown.includes('Out of Scope'));
});
