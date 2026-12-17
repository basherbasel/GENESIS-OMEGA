import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCompanyCliFromJson } from './omega_company_cli.js';

test('runCompanyCliFromJson returns exitCode 0 for valid project payload', () => {
  const payload = JSON.stringify({
    projectName: 'CLI-Valid-Check',
    idea: 'Validate CLI execution',
    requestedLanguages: ['TypeScript', 'Python'],
    requirements: ['Deterministic output'],
    materialsAndReferences: ['Local runtime spec'],
    equations: [{ id: 'e1', title: 'Sum', expression: 'x + y', variables: { x: 2, y: 5 }, result: 7 }],
    algorithms: [{ name: 'Check', timeComplexity: 'O(1)', spaceComplexity: 'O(1)', deterministic: true, stepsSummary: ['Verify'] }],
    artifacts: [],
  });
  const res = runCompanyCliFromJson(payload);
  assert.equal(res.exitCode, 0);
  assert.equal(JSON.parse(res.output).status, 'VERIFIED');
});

test('runCompanyCliFromJson fails closed with exitCode 1 on invalid JSON', () => {
  const res = runCompanyCliFromJson('{corrupt-json');
  assert.equal(res.exitCode, 1);
  assert.equal(JSON.parse(res.output).status, 'FAIL_CLOSED');
});
