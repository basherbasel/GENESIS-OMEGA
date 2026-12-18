import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ALGORITHM_FAMILIES,
  DATA_FORMATS,
  DATA_STRUCTURES,
  ECOSYSTEM_LANGUAGE_MAP,
  FLEET_LANGUAGES,
  MATH_DOMAINS,
  getAlgorithmFamily,
  getDataFormat,
  getDataStructure,
  getFleetLanguage,
  getFleetMatrixStats,
  getMathDomain,
  languagesForFile,
  resolveFleetLanguage,
} from './capability_matrix';
import {
  FLEET_AGENT_IDS,
  FLEET_AGENTS,
  FLEET_CONTRACT_VERSION,
  GLOBAL_ANTI_HALLUCINATION_RULES,
  buildAgentSystemPrompt,
  fleetCatalogIssues,
  getFleetAgent,
  getFleetCoverage,
  listFleetAgents,
} from './agent_roster';
import {
  FleetRoutingError,
  buildFleetStagePrompt,
  detectFleetLanguages,
  fleetKeywordMatches,
  normalizeMissionText,
  routeFleetMission,
  type FleetRouteInput,
} from './router';
import type { FleetAgentId } from './agent_roster';
import {
  FleetDispatchError,
  dispatchFleetMission,
  type FleetAdvisoryOutput,
  type FleetDispatchReport,
  type FleetEvent,
  type FleetSynthesisInput,
} from './dispatcher';
import { brainInferenceOptions, resolveBrainModel } from '../brains/brain_registry';

function tempDir(prefix = 'omega-fleet-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 20 });
}

/* ------------------------------- capability matrix ------------------------------- */

test('capability matrix has full deterministic catalogs and lookups', () => {
  assert.deepEqual(getFleetMatrixStats(), {
    languageCount: 40,
    algorithmFamilyCount: 17,
    dataStructureCount: 16,
    mathDomainCount: 15,
    dataFormatCount: 8,
  });
  assert.equal(FLEET_LANGUAGES.length, 40);
  assert.equal(ALGORITHM_FAMILIES.length, 17);
  assert.equal(DATA_STRUCTURES.length, 16);
  assert.equal(MATH_DOMAINS.length, 15);
  assert.equal(DATA_FORMATS.length, 8);
  assert.equal(new Set(FLEET_LANGUAGES.map((item) => item.id)).size, 40);
  assert.equal(resolveFleetLanguage('C++')?.id, 'cpp');
  assert.equal(resolveFleetLanguage('c++20')?.id, 'cpp');
  assert.equal(resolveFleetLanguage('Python 3')?.id, 'python');
  assert.deepEqual(languagesForFile('src/main.rs'), ['rust']);
  assert.ok(languagesForFile('src/App.tsx').includes('typescript'));
  assert.equal(getFleetLanguage('solidity')?.name, 'Solidity');
  assert.ok(getAlgorithmFamily('shortest-paths')?.algorithms.includes('Dijkstra'));
  assert.ok(getDataStructure('lru-cache')?.complexity.startsWith('O(1)'));
  assert.ok((getMathDomain('control-theory')?.equations.length || 0) >= 2);
  assert.equal(getDataFormat('json')?.name, 'JSON');
  assert.equal(Object.keys(ECOSYSTEM_LANGUAGE_MAP).length, 18);
  assert.equal(ECOSYSTEM_LANGUAGE_MAP.flutter, 'dart');
  for (const family of ALGORITHM_FAMILIES) assert.ok(family.timeComplexity && family.spaceComplexity && family.verification.length > 0);
  for (const domain of MATH_DOMAINS) assert.ok(domain.equations.length > 0 && domain.guards.length > 0);
});

/* ------------------------------------ roster ------------------------------------ */

test('agent roster has 25 valid specialists, full coverage and zero catalog issues', () => {
  assert.equal(FLEET_AGENTS.length, 25);
  assert.equal(new Set(FLEET_AGENT_IDS).size, 25);
  assert.deepEqual(fleetCatalogIssues(), []);
  const archived = getFleetAgent('software-architect');
  assert.equal(archived?.canImplement, false);
  assert.equal(getFleetAgent('unknown-agent'), undefined);
  assert.equal(listFleetAgents().length, 25);
  const listedIds = listFleetAgents().map((agent) => agent.id);
  assert.deepEqual(listedIds, [...listedIds].sort((a, b) => a.localeCompare(b)));
  for (const agent of FLEET_AGENTS) {
    assert.ok(agent.labelAr.trim().length > 0);
    assert.ok(agent.labelEn.trim().length > 0);
    assert.ok(agent.skills.length > 0 && agent.methods.length > 0);
    assert.ok(agent.deliverables.length > 0 && agent.verificationGates.length > 0);
    assert.ok(agent.antiHallucination.length > 0);
    assert.ok(agent.keywords.some((kw) => /[\u0600-\u06ff]/.test(kw)));
    assert.ok(agent.keywords.some((kw) => /[a-z]/i.test(kw)));
    const prompt = buildAgentSystemPrompt(agent);
    assert.ok(prompt.includes(agent.labelEn));
    assert.ok(prompt.includes(FLEET_CONTRACT_VERSION));
    assert.ok(prompt.length <= 2600);
  }
  assert.ok(GLOBAL_ANTI_HALLUCINATION_RULES.length >= 8);
  assert.throws(() => buildAgentSystemPrompt('no-such-agent'), /UNKNOWN_FLEET_AGENT/);

  const coverage = getFleetCoverage();
  assert.equal(coverage.contract, FLEET_CONTRACT_VERSION);
  assert.equal(coverage.agentCount, 25);
  assert.equal(coverage.implementableAgents, 24);
  assert.equal(coverage.advisoryOnlyAgents, 1);
  assert.equal(coverage.languageCount, 40);
  assert.equal(coverage.coveredLanguages.length, 40);
  assert.deepEqual(coverage.uncoveredLanguages, []);
  assert.equal(coverage.ecosystemCount, 18);
  assert.equal(coverage.ecosystemsMapped, 18);
  assert.deepEqual(coverage.unmappedEcosystems, []);
  assert.equal(coverage.departmentCount, 10);
  assert.equal(coverage.coveredDepartments.length, 10);
  assert.deepEqual(coverage.brainRoles, ['architect', 'coder', 'healer', 'auditor']);
});

/* ------------------------------------ router ------------------------------------ */

test('router routes an English backend brief deterministically with bounded prompts', () => {
  const input: FleetRouteInput = {
    mission: 'Build a REST API with authentication and rate limiting in TypeScript',
    title: 'Auth API',
    fileHints: ['src/api.ts'],
  };
  const first = routeFleetMission(input);
  const second = routeFleetMission(input);
  assert.deepEqual(first, second);
  assert.equal(first.contract, FLEET_CONTRACT_VERSION);
  assert.match(first.id, /^fleet-[a-f0-9]{16}$/);
  assert.equal(first.squad[0].agentId, 'backend-engineer');
  assert.equal(first.squad[0].role, 'lead');
  assert.ok(first.detectedLanguages.includes('typescript'));
  assert.ok(first.squad[0].matchedKeywords.length >= 2);
  assert.ok(['medium', 'high'].includes(first.confidence.level));
  assert.ok(first.stages.length >= 1 && first.stages.length <= 3);
  for (const stage of first.stages) {
    assert.ok(stage.prompt.length <= 6000);
    assert.equal(stage.promptChars, stage.prompt.length);
    assert.ok(stage.prompt.includes('Return STRICT JSON only'));
    assert.ok(stage.prompt.includes('Global anti-hallucination rules'));
    assert.ok(stage.prompt.includes('"verificationCommands"'));
  }
  assert.ok(first.gates.length >= 3);
  assert.ok(first.gates.some((gate) => /strict json/i.test(gate)));
});

test('router routes an Arabic AI mission to the AI/ML specialist', () => {
  const plan = routeFleetMission({
    mission: 'ابنِ نموذج تعلم آلي لتصنيف النصوص باستخدام Python مع تقييم على بيانات محجوزة',
  });
  assert.equal(plan.squad[0].agentId, 'ai-ml-engineer');
  assert.equal(plan.reportLanguage, 'ar');
  assert.ok(plan.detectedLanguages.includes('python'));
  assert.ok(plan.ecosystemHints.includes('python'));
  assert.ok(plan.squad[0].matchedKeywords.some((kw) => /[\u0600-\u06ff]/.test(kw)));
  assert.ok(plan.stages[0].prompt.includes('ابنِ نموذج تعلم آلي'));
  assert.ok(plan.confidence.score > 0);
});

test('router routes an Arabic embedded mission with explicit C language to firmware specialist', () => {
  const plan = routeFleetMission({
    mission: 'اكتب برنامج مدمج لمتحكم STM32 يقرأ حساس عبر I2C ويرسل إطارات UART مع CRC',
    targetLanguage: 'c',
  });
  assert.equal(plan.squad[0].agentId, 'embedded-engineer');
  assert.ok(plan.detectedLanguages.includes('c'));
  assert.ok(plan.ecosystemHints.includes('c'));
  assert.ok(plan.squad[0].matchedKeywords.includes('firmware') === false);
  assert.ok(plan.squad[0].matchedKeywords.length >= 4);
  assert.ok(plan.stages[0].prompt.includes('Detected languages: c'));
});

test('Arabic normalization strips diacritics/tatweel and routes normalized keywords', () => {
  assert.equal(normalizeMissionText('أإآىة'), 'ااايه');
  assert.equal(normalizeMissionText('تَصــميمُ'), normalizeMissionText('تصميم'));
  const plan = routeFleetMission({ mission: 'تَصميم مِعمارية خِدمات مُصغرة' });
  assert.equal(plan.squad[0].agentId, 'software-architect');
  assert.equal(plan.reportLanguage, 'ar');
  assert.ok(plan.squad[0].matchedKeywords.includes('معمارية'));
  assert.ok(plan.needsMoreContext.some((item) => item.includes('No programming language detected')));
  assert.ok(fleetKeywordMatches(normalizeMissionText('تَصمِيم'), 'تصميم'));
  assert.equal(fleetKeywordMatches('javascript engine', 'java'), false);
  assert.equal(fleetKeywordMatches('java service', 'java'), true);
  assert.equal(fleetKeywordMatches('sql migrations', 'migration'), true);
});

test('language detection separates java from javascript and merges explicit hints', () => {
  const javaOnly = detectFleetLanguages({ text: 'Build a Java backend service' });
  assert.ok(javaOnly.languages.includes('java'));
  assert.equal(javaOnly.languages.includes('javascript'), false);

  const jsOnly = detectFleetLanguages({ text: 'Build a JavaScript browser app' });
  assert.ok(jsOnly.languages.includes('javascript'));
  assert.equal(jsOnly.languages.includes('java'), false);

  const hinted = detectFleetLanguages({ text: 'Fix the parser', fileHints: ['src/app.js', 'main.rs'] });
  assert.ok(hinted.languages.includes('javascript'));
  assert.ok(hinted.languages.includes('rust'));

  const unknown = detectFleetLanguages({ text: 'Write a program', targetLanguage: 'brainfuck' });
  assert.deepEqual(unknown.unrecognized, ['brainfuck']);
  const ranked = routeFleetMission({
    mission: 'Write a program in Brainfuck for sorting numbers',
    targetLanguage: 'brainfuck',
  });
  assert.ok(ranked.needsMoreContext.some((item) => item.includes('brainfuck')));
});

test('explicit agent override, maxAgents clamping and routing errors behave fail-closed', () => {
  const forced = routeFleetMission({
    mission: 'Build a REST API with authentication in TypeScript',
    agentId: 'mobile-engineer',
    maxAgents: 2,
  });
  assert.equal(forced.squad[0].agentId, 'mobile-engineer');
  assert.equal(forced.squad[0].forced, true);
  assert.equal(forced.squad[0].role, 'lead');
  assert.equal(forced.squad.length, 2);

  const broad = routeFleetMission({
    mission:
      'Build a TypeScript React frontend, REST API, SQL database, Kubernetes cloud deployment, security audit, tests, embedded firmware and game physics',
    maxAgents: 99,
  });
  assert.equal(broad.squad.length, 6);

  const single = routeFleetMission({ mission: 'Build a REST API in TypeScript', maxAgents: 0 });
  assert.equal(single.squad.length, 1);

  assert.throws(
    () => routeFleetMission({ mission: '   ' }),
    (err: unknown) => err instanceof FleetRoutingError && err.code === 'EMPTY_MISSION',
  );
  assert.throws(
    () => routeFleetMission({ mission: 'Build a REST API', agentId: 'ghost-agent' }),
    (err: unknown) => err instanceof FleetRoutingError && err.code === 'UNKNOWN_AGENT',
  );
});

test('router falls back honestly with zero confidence when no evidence matches', () => {
  const plan = routeFleetMission({ mission: 'zzzz qqqq wwww' });
  assert.deepEqual(plan.detectedLanguages, []);
  assert.deepEqual(plan.squad.map((member) => member.agentId), ['software-architect', 'test-engineer', 'security-engineer']);
  assert.deepEqual(plan.squad.map((member) => member.role), ['lead', 'verifier', 'verifier']);
  assert.ok(plan.squad.every((member) => member.score === 0 && member.matchedKeywords.length === 0));
  assert.equal(plan.confidence.level, 'low');
  assert.equal(plan.confidence.score, 0);
  assert.ok(plan.needsMoreContext.some((item) => /baseline/i.test(item)));
  assert.ok(plan.needsMoreContext.some((item) => /very short/i.test(item)));
  assert.equal(plan.stages.length, 3);
  assert.ok(plan.stages.every((stage) => stage.prompt.length <= 6000));
});

test('diverse English and Arabic briefs route to distinct specialist leads', () => {
  const cases: Array<{ name: string; input: FleetRouteInput; lead: FleetAgentId }> = [
    {
      name: 'backend-api',
      input: { mission: 'Build a REST API with authentication and rate limiting in TypeScript' },
      lead: 'backend-engineer',
    },
    {
      name: 'frontend-ui',
      input: { mission: 'Build a responsive React UI with accessible components in TypeScript' },
      lead: 'frontend-engineer',
    },
    {
      name: 'database-schema',
      input: { mission: 'Design a normalized SQL schema with indexes and migrations' },
      lead: 'database-engineer',
    },
    {
      name: 'algorithms-graph',
      input: { mission: 'Implement a red-black tree and Dijkstra shortest path in Python' },
      lead: 'algorithms-engineer',
    },
    {
      name: 'embedded-firmware',
      input: { mission: 'Write firmware for STM32 reading I2C sensors over UART in C' },
      lead: 'embedded-engineer',
    },
    {
      name: 'robotics-control',
      input: { mission: 'Model a PID controller with Kalman filter for a drone in Python' },
      lead: 'robotics-engineer',
    },
    {
      name: 'graphics-render',
      input: { mission: 'Render a 3D scene with WebGL shaders and ray tracing in TypeScript' },
      lead: 'graphics-engineer',
    },
    {
      name: 'security-arabic',
      input: { mission: 'راجع أمان المصادقة وثغرات الحقن في خدمة Python' },
      lead: 'security-engineer',
    },
    {
      name: 'data-etl',
      input: { mission: 'Build an ETL pipeline with Parquet and data quality checks in Python' },
      lead: 'data-engineer',
    },
    {
      name: 'compiler-language',
      input: { mission: 'Write a lexer, parser and type checker for a small programming language in Rust' },
      lead: 'language-engineer',
    },
  ];
  for (const item of cases) {
    const plan = routeFleetMission(item.input);
    assert.equal(plan.squad[0].agentId, item.lead, `${item.name} routed to ${plan.squad[0].agentId}`);
    assert.ok(plan.squad.length >= 1);
  }
});

test('stage prompt builder preserves strict schemas, classifies roles and enforces bounds', () => {
  const agent = getFleetAgent('backend-engineer')!;
  const advisory = buildFleetStagePrompt({
    agent,
    role: 'lead',
    index: 1,
    mission: 'Build a REST API in TypeScript ' + 'x'.repeat(20000),
    title: 'Huge mission',
    detectedLanguages: ['typescript'],
    reportLanguage: 'en',
    needsMoreContext: ['gap '.repeat(200)],
    evidence: Array.from({ length: 6 }, () => 'evidence '.repeat(200)),
    mode: 'advisory',
  });
  assert.ok(advisory.length <= 6000);
  assert.ok(advisory.includes('Return STRICT JSON only'));
  assert.ok(advisory.includes('"findings"'));
  assert.ok(advisory.includes('"verificationCommands"'));
  assert.ok(advisory.includes('Never claim any command or test ran'));

  const implement = buildFleetStagePrompt({
    agent,
    role: 'specialist',
    index: 2,
    mission: 'Add multiply helper',
    detectedLanguages: ['typescript'],
    targetFiles: ['src/calc.ts'],
    workspaceContext: 'export const x = 1;\n'.repeat(4000),
    mode: 'implement',
    maxChars: 4000,
  });
  assert.ok(implement.length <= 4000);
  assert.ok(implement.includes('Target files (only these may change): src/calc.ts'));
  assert.ok(implement.includes('"architectureSummary"'));
  assert.ok(implement.includes('"files"'));
  assert.ok(implement.includes('Global anti-hallucination rules'));
  assert.ok(implement.includes('mode: implement'));

  const byId = buildFleetStagePrompt({ agent: 'test-engineer', role: 'verifier', index: 3, mission: 'Verify tests' });
  assert.ok(byId.includes('Test & QA Engineer'));
  assert.ok(byId.includes('mode: advisory'));
});

/* ------------------------------- dispatcher tests ------------------------------- */

const BASE_ADVISORY: FleetAdvisoryOutput = {
  summary: 'Grounded advisory summary.',
  findings: [],
  plan: ['Inspect module boundaries', 'Add focused tests'],
  assumptions: ['Workspace files are the source of truth.'],
  unresolved: ['No command was executed.'],
  verificationCommands: ['node --test'],
};

function advisoryJson(overrides: Partial<FleetAdvisoryOutput> = {}): string {
  return JSON.stringify({ ...BASE_ADVISORY, ...overrides });
}

function implementJson(
  files: Array<{ path: string; content: string }>,
  architectureSummary = 'Implement the helper inside the target file.',
): string {
  return JSON.stringify({ architectureSummary, files, unresolved: [] });
}

test('dispatcher advisory mode returns grounded output, audits/events and never executes commands', async () => {
  const dir = tempDir('omega-fleet-adv-');
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'src', 'notes.ts'),
      'export const A = 1;\nexport const B = 2;\nexport const C = 3;\n',
    );
    const plan = routeFleetMission({
      mission: 'Build a REST API with authentication in TypeScript',
      fileHints: ['src/notes.ts'],
    });
    const synthInputs: FleetSynthesisInput[] = [];
    const audits: Array<{ action: string; target: string; outcome: unknown; detail?: string }> = [];
    const events: FleetEvent[] = [];
    const report = await dispatchFleetMission({
      plan,
      mode: 'advisory',
      workspaceDir: dir,
      maxStages: 1,
      deps: {
        synthesize: async (input) => {
          synthInputs.push(input);
          return {
            text: advisoryJson({
              findings: [{ claim: 'Exports three constants', file: 'src/notes.ts', line: 2, severity: 'info' }],
            }),
          };
        },
        audit: (entry) => audits.push(entry),
        onEvent: (event) => events.push(event),
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.mode, 'advisory');
    assert.equal(report.contract, FLEET_CONTRACT_VERSION);
    assert.equal(report.verificationRan, false);
    assert.deepEqual(report.filesWritten, []);
    assert.equal(report.errorCode, undefined);
    assert.equal(report.stages.length, 1);
    const stage = report.stages[0];
    assert.equal(stage.status, 'completed');
    assert.equal(stage.mode, 'advisory');
    assert.equal(stage.role, 'lead');
    assert.equal(stage.agentId, 'backend-engineer');
    assert.equal(stage.citationsChecked, 1);
    assert.deepEqual(stage.verificationCommands, ['node --test']);
    assert.equal(stage.advisory?.findings.length, 1);
    assert.equal(stage.errorCode, undefined);

    assert.deepEqual(audits.map((entry) => entry.action), ['fleet.stage', 'fleet.dispatch_complete']);
    assert.deepEqual(events.map((event) => event.type), ['fleet.stage', 'fleet.complete']);
    const completeEvent = events[1];
    assert.equal(completeEvent.type, 'fleet.complete');
    if (completeEvent.type === 'fleet.complete') assert.equal(completeEvent.passed, true);

    assert.equal(synthInputs.length, 1);
    const input = synthInputs[0];
    assert.equal(input.agent.id, 'backend-engineer');
    assert.equal(input.mode, 'advisory');
    assert.ok(input.system.includes('Backend Engineer'));
    assert.ok(input.system.includes('Global anti-hallucination rules'));
    assert.ok(input.prompt.length <= 6000);
    assert.ok(input.prompt.includes('mode: advisory'));
    assert.ok(input.prompt.includes('Return STRICT JSON only'));
  } finally {
    removeDir(dir);
  }
});

test('dispatcher advisory mode rejects hallucinated citations and out-of-range lines', async () => {
  const dir = tempDir('omega-fleet-cite-');
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'src', 'notes.ts'),
      'export const A = 1;\nexport const B = 2;\nexport const C = 3;\n',
    );
    const plan = routeFleetMission({ mission: 'Build a REST API in TypeScript' });
    const run = (
      finding: FleetAdvisoryOutput['findings'][number],
      workspaceDir?: string,
    ): Promise<FleetDispatchReport> =>
      dispatchFleetMission({
        plan,
        mode: 'advisory',
        ...(workspaceDir ? { workspaceDir } : {}),
        maxStages: 1,
        deps: { synthesize: async () => ({ text: advisoryJson({ findings: [finding] }) }) },
      });

    const ghost = await run({ claim: 'Ghost file', file: 'src/ghost.ts', line: 1 }, dir);
    assert.equal(ghost.passed, false);
    assert.equal(ghost.errorCode, 'HALLUCINATED_EVIDENCE');
    assert.deepEqual(ghost.filesWritten, []);
    assert.equal(ghost.stages[0].status, 'failed');
    assert.equal(ghost.stages[0].errorCode, 'HALLUCINATED_EVIDENCE');
    assert.equal(ghost.stages[0].citationsChecked, 1);

    const outOfRange = await run({ claim: 'Out of range', file: 'src/notes.ts', line: 99 }, dir);
    assert.equal(outOfRange.passed, false);
    assert.equal(outOfRange.errorCode, 'EVIDENCE_OUT_OF_RANGE');
    assert.equal(outOfRange.stages[0].errorCode, 'EVIDENCE_OUT_OF_RANGE');
    assert.deepEqual(outOfRange.filesWritten, []);

    const noWorkspace = await run({ claim: 'No workspace', file: 'src/notes.ts' });
    assert.equal(noWorkspace.passed, false);
    assert.equal(noWorkspace.errorCode, 'HALLUCINATED_EVIDENCE');
    assert.equal(noWorkspace.stages[0].errorCode, 'HALLUCINATED_EVIDENCE');

    const lineOnly = await run({ claim: 'Line without file', line: 1 });
    assert.equal(lineOnly.passed, false);
    assert.equal(lineOnly.errorCode, 'HALLUCINATED_EVIDENCE');

    const traversal = await run({ claim: 'Traversal', file: '../outside.ts' }, dir);
    assert.equal(traversal.passed, false);
    assert.equal(traversal.errorCode, 'HALLUCINATED_EVIDENCE');
    assert.equal(traversal.verificationRan, false);
  } finally {
    removeDir(dir);
  }
});

test('dispatcher advisory mode enforces strict JSON schema with no extra or missing keys', async () => {
  const plan = routeFleetMission({ mission: 'Build a REST API in TypeScript' });
  const run = (text: string): Promise<FleetDispatchReport> =>
    dispatchFleetMission({
      plan,
      mode: 'advisory',
      maxStages: 1,
      deps: { synthesize: async () => ({ text }) },
    });

  const malformed = await run('this is not json');
  assert.equal(malformed.errorCode, 'STRICT_JSON_FAILED');

  const extra = await run(JSON.stringify({ ...BASE_ADVISORY, extraField: true }));
  assert.equal(extra.errorCode, 'STRICT_JSON_FAILED');

  const missingObject: Record<string, unknown> = { ...BASE_ADVISORY };
  delete missingObject.unresolved;
  const missing = await run(JSON.stringify(missingObject));
  assert.equal(missing.errorCode, 'STRICT_JSON_FAILED');

  const findingExtra = await run(
    advisoryJson({
      findings: [{ claim: 'x', file: 'a.ts', extra: 1 } as FleetAdvisoryOutput['findings'][number]],
    }),
  );
  assert.equal(findingExtra.errorCode, 'STRICT_JSON_FAILED');

  const badSeverity = await run(
    advisoryJson({
      findings: [{ claim: 'x', severity: 'critical' as unknown as 'high' }],
    }),
  );
  assert.equal(badSeverity.errorCode, 'STRICT_JSON_FAILED');

  for (const report of [malformed, extra, missing, findingExtra, badSeverity]) {
    assert.equal(report.passed, false);
    assert.equal(report.verificationRan, false);
    assert.deepEqual(report.filesWritten, []);
    assert.equal(report.stages[0].status, 'failed');
    assert.equal(report.stages[0].errorCode, 'STRICT_JSON_FAILED');
  }
});

test('dispatcher fails closed when local synthesis errors, returns empty output or throws', async () => {
  const plan = routeFleetMission({ mission: 'Build a REST API in TypeScript' });

  const bridgeFail = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    deps: {
      synthesize: async () => ({ text: '', error: 'ollama unreachable', errorCode: 'OLLAMA_UNAVAILABLE' }),
    },
  });
  assert.equal(bridgeFail.passed, false);
  assert.equal(bridgeFail.errorCode, 'OLLAMA_UNAVAILABLE');
  assert.equal(bridgeFail.stages[0].status, 'failed');
  assert.equal(bridgeFail.stages[0].errorCode, 'OLLAMA_UNAVAILABLE');
  assert.match(bridgeFail.stages[0].errorDetail || '', /ollama unreachable/);

  const thrown = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    deps: {
      synthesize: async () => {
        throw new Error('bridge crashed');
      },
    },
  });
  assert.equal(thrown.passed, false);
  assert.equal(thrown.errorCode, 'LOCAL_SYNTHESIS_FAILED');
  assert.match(thrown.stages[0].errorDetail || '', /bridge crashed/);

  const empty = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    deps: { synthesize: async () => ({ text: '   ' }) },
  });
  assert.equal(empty.passed, false);
  assert.equal(empty.errorCode, 'LOCAL_SYNTHESIS_FAILED');
  assert.equal(empty.stages[0].status, 'failed');
});

test('dispatcher honors caller abort signals and per-stage timeouts', async () => {
  const plan = routeFleetMission({ mission: 'Build a REST API in TypeScript' });
  let called = 0;
  const events: FleetEvent[] = [];
  const controller = new AbortController();
  controller.abort();

  const aborted = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    signal: controller.signal,
    deps: {
      synthesize: async () => {
        called += 1;
        return { text: advisoryJson() };
      },
      onEvent: (event) => events.push(event),
    },
  });
  assert.equal(called, 0);
  assert.equal(aborted.passed, false);
  assert.equal(aborted.errorCode, 'ABORTED');
  assert.deepEqual(aborted.stages, []);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'fleet.complete');
  if (events[0].type === 'fleet.complete') assert.equal(events[0].passed, false);

  const abortedMidStage = new AbortController();
  const midAborted = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    signal: abortedMidStage.signal,
    deps: {
      synthesize: async (input) => {
        abortedMidStage.abort();
        assert.equal(input.signal.aborted, true);
        return { text: advisoryJson() };
      },
    },
  });
  assert.equal(midAborted.passed, false);
  assert.equal(midAborted.errorCode, 'ABORTED');

  const timedOut = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    timeoutMs: 50,
    deps: {
      synthesize: async (input) => {
        await new Promise<void>((resolve) => {
          if (input.signal.aborted) resolve();
          else input.signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return { text: advisoryJson() };
      },
    },
  });
  assert.equal(timedOut.passed, false);
  assert.equal(timedOut.errorCode, 'TIMEOUT');
  assert.equal(timedOut.stages[0].status, 'failed');
  assert.equal(timedOut.stages[0].errorCode, 'TIMEOUT');
  assert.deepEqual(timedOut.filesWritten, []);
});

test('dispatcher resolves brain models through injected and default selectors', async () => {
  const plan = routeFleetMission({
    mission: 'Review authentication security vulnerabilities in a TypeScript REST API',
    agentId: 'security-engineer',
  });
  assert.equal(plan.squad[0].agentId, 'security-engineer');
  assert.equal(plan.squad[0].brainRole, 'auditor');

  const seen: FleetSynthesisInput[] = [];
  let resolvedAgentId = '';
  const custom = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    deps: {
      resolveModel: (agent) => {
        resolvedAgentId = agent.id;
        return { model: 'omega-auditor', numCtx: 4096, numPredict: 1024 };
      },
      synthesize: async (input) => {
        seen.push(input);
        return { text: advisoryJson() };
      },
    },
  });
  assert.equal(custom.passed, true);
  assert.equal(resolvedAgentId, 'security-engineer');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].model, 'omega-auditor');
  assert.equal(seen[0].numCtx, 4096);
  assert.equal(seen[0].numPredict, 1024);
  assert.equal(custom.stages[0].modelUsed, 'omega-auditor');
  assert.equal(custom.stages[0].agentId, 'security-engineer');

  const defaults: FleetSynthesisInput[] = [];
  const defaulted = await dispatchFleetMission({
    plan,
    mode: 'advisory',
    maxStages: 1,
    deps: {
      synthesize: async (input) => {
        defaults.push(input);
        return { text: advisoryJson() };
      },
    },
  });
  assert.equal(defaulted.passed, true);
  const expectedModel = resolveBrainModel('auditor', new Set<string>());
  const expectedOptions = brainInferenceOptions('auditor');
  assert.equal(defaults.length, 1);
  assert.equal(defaults[0].agent.brainRole, 'auditor');
  assert.equal(defaults[0].model, expectedModel);
  assert.equal(defaults[0].numCtx, expectedOptions.numCtx);
  assert.equal(defaults[0].numPredict, expectedOptions.numPredict);
  assert.equal(defaulted.stages[0].modelUsed, expectedModel);
});

test('dispatcher implement mode gates, writes atomically and reports syntax/grounding evidence', async () => {
  const dir = tempDir('omega-fleet-impl-');
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    const original =
      'export function add(a: number, b: number): number {\n  return a + b;\n}\n';
    fs.writeFileSync(path.join(dir, 'src', 'calc.ts'), original);
    const plan = routeFleetMission({
      mission: 'Add a multiply helper to the React TypeScript calculator component',
      agentId: 'frontend-engineer',
      fileHints: ['src/calc.ts'],
    });
    assert.equal(plan.squad[0].agentId, 'frontend-engineer');
    assert.equal(plan.squad[0].role, 'lead');

    const next =
      'export function add(a: number, b: number): number {\n  return a + b;\n}\n\n' +
      'export function multiply(a: number, b: number): number {\n  return a * b;\n}\n';
    const synthInputs: FleetSynthesisInput[] = [];
    const report = await dispatchFleetMission({
      plan,
      mode: 'implement',
      workspaceDir: dir,
      targetFiles: ['src/calc.ts'],
      maxStages: 1,
      deps: {
        synthesize: async (input) => {
          synthInputs.push(input);
          return {
            text: implementJson([{ path: 'src/calc.ts', content: next }], 'Add multiply beside add.'),
          };
        },
      },
    });

    assert.equal(report.passed, true);
    assert.equal(report.mode, 'implement');
    assert.equal(report.verificationRan, false);
    assert.equal(report.errorCode, undefined);
    assert.deepEqual(report.filesWritten, ['src/calc.ts']);
    assert.equal(report.stages.length, 1);
    const stage = report.stages[0];
    assert.equal(stage.status, 'completed');
    assert.equal(stage.role, 'lead');
    assert.equal(stage.mode, 'implement');
    assert.equal(stage.syntaxGate?.ok, true);
    assert.equal(stage.grounding?.blocked, false);
    assert.deepEqual(stage.grounding?.findings, []);
    assert.equal(stage.securityFindings, 0);
    assert.deepEqual(stage.implementation?.files, ['src/calc.ts']);
    assert.equal(stage.implementation?.architectureSummary, 'Add multiply beside add.');
    assert.equal(fs.readFileSync(path.join(dir, 'src', 'calc.ts'), 'utf8'), next);

    assert.equal(synthInputs.length, 1);
    const input = synthInputs[0];
    assert.equal(input.mode, 'implement');
    assert.ok(input.system.includes('Frontend Engineer'));
    assert.ok(input.prompt.includes('src/calc.ts'));
    assert.ok(input.prompt.includes('export function add'));
    assert.ok(input.prompt.includes('"architectureSummary"'));
    assert.ok(input.prompt.includes('mode: implement'));
    assert.ok(input.prompt.length <= 6000);
  } finally {
    removeDir(dir);
  }
});

test('dispatcher implement mode rejects unscoped files, placeholder stubs and malformed schemas without writing', async () => {
  const dir = tempDir('omega-fleet-reject-');
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    const original = 'export function add(a: number, b: number): number {\n  return a + b;\n}\n';
    fs.writeFileSync(path.join(dir, 'src', 'calc.ts'), original);
    const plan = routeFleetMission({
      mission: 'Add a multiply helper in TypeScript',
      agentId: 'frontend-engineer',
      fileHints: ['src/calc.ts'],
    });
    const run = (text: string): Promise<FleetDispatchReport> =>
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: dir,
        targetFiles: ['src/calc.ts'],
        maxStages: 1,
        deps: { synthesize: async () => ({ text }) },
      });

    const unscoped = await run(
      implementJson([{ path: 'src/other.ts', content: 'export const x = 1;\n' }]),
    );
    assert.equal(unscoped.passed, false);
    assert.equal(unscoped.errorCode, 'UNSCOPED_FILE');
    assert.equal(unscoped.stages[0].status, 'failed');
    assert.equal(fs.readFileSync(path.join(dir, 'src', 'calc.ts'), 'utf8'), original);

    const placeholder = await run(
      implementJson([
        {
          path: 'src/calc.ts',
          content:
            '// TODO implement addition\nexport function multiply(a: number, b: number): number {\n  return a * b;\n}\n',
        },
      ]),
    );
    assert.equal(placeholder.passed, false);
    assert.equal(placeholder.errorCode, 'PLACEHOLDER_STUB');
    assert.match(placeholder.stages[0].errorDetail || '', /TODO/);

    const lowerPlaceholder = await run(
      implementJson([
        {
          path: 'src/calc.ts',
          content:
            'export function multiply(a: number, b: number): number {\n  // not implemented yet\n  return a * b;\n}\n',
        },
      ]),
    );
    assert.equal(lowerPlaceholder.passed, false);
    assert.equal(lowerPlaceholder.errorCode, 'PLACEHOLDER_STUB');

    const malformed = await run(
      JSON.stringify({ architectureSummary: 'bad', files: 'not-an-array', unresolved: [] }),
    );
    assert.equal(malformed.passed, false);
    assert.equal(malformed.errorCode, 'STRICT_JSON_FAILED');

    for (const report of [unscoped, placeholder, lowerPlaceholder, malformed]) {
      assert.equal(report.verificationRan, false);
      assert.deepEqual(report.filesWritten, []);
      assert.equal(fs.readFileSync(path.join(dir, 'src', 'calc.ts'), 'utf8'), original);
    }
  } finally {
    removeDir(dir);
  }
});

test('dispatcher implement mode blocks secrets, dangerous statics and syntax failures before writing', async () => {
  const dir = tempDir('omega-fleet-gates-');
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    const original = 'export function add(a: number, b: number): number {\n  return a + b;\n}\n';
    const target = path.join(dir, 'src', 'calc.ts');
    fs.writeFileSync(target, original);
    const plan = routeFleetMission({
      mission: 'Add a multiply helper in TypeScript',
      agentId: 'frontend-engineer',
      fileHints: ['src/calc.ts'],
    });
    const run = (content: string): Promise<FleetDispatchReport> =>
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: dir,
        targetFiles: ['src/calc.ts'],
        maxStages: 1,
        deps: {
          synthesize: async () => ({
            text: implementJson([{ path: 'src/calc.ts', content }]),
          }),
        },
      });

    // Secret-like values are assembled at runtime so tracked test source stays clean.
    const secretValue = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
    const secretReport = await run('export const awsKey = "' + secretValue + '";\n');
    assert.equal(secretReport.passed, false);
    assert.equal(secretReport.errorCode, 'SECURITY_GATE_FAILED');
    assert.ok((secretReport.stages[0].securityFindings || 0) > 0);
    assert.match(secretReport.stages[0].errorDetail || '', /AWS Access Key|src\/calc\.ts/);
    assert.equal(fs.readFileSync(target, 'utf8'), original);

    const evalName = ['ev', 'al'].join('');
    const staticReport = await run(
      'export function run(input: string): string {\n  return ' + evalName + '(input);\n}\n',
    );
    assert.equal(staticReport.passed, false);
    assert.equal(staticReport.errorCode, 'SECURITY_GATE_FAILED');
    assert.ok((staticReport.stages[0].securityFindings || 0) > 0);
    assert.equal(fs.readFileSync(target, 'utf8'), original);

    const syntaxReport = await run(
      'export function add(a: number, b: number): number {\n  return a + b;\n',
    );
    assert.equal(syntaxReport.passed, false);
    assert.equal(syntaxReport.errorCode, 'SYNTAX_GATE_FAILED');
    assert.equal(syntaxReport.stages[0].status, 'failed');
    assert.equal(syntaxReport.stages[0].syntaxGate?.ok, false);
    assert.ok((syntaxReport.stages[0].syntaxGate?.failures.length || 0) >= 1);
    assert.equal(syntaxReport.stages[0].syntaxGate?.failures[0].file, 'src/calc.ts');

    for (const report of [secretReport, staticReport, syntaxReport]) {
      assert.deepEqual(report.filesWritten, []);
      assert.equal(report.verificationRan, false);
      assert.equal(fs.readFileSync(target, 'utf8'), original);
    }
  } finally {
    removeDir(dir);
  }
});

test('dispatcher implement mode blocks hallucinated imports and unresolved symbols', async () => {
  const dir = tempDir('omega-fleet-ground-');
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    const original = 'export function add(a: number, b: number): number {\n  return a + b;\n}\n';
    const target = path.join(dir, 'src', 'calc.ts');
    fs.writeFileSync(target, original);
    const lib = 'export function realHelper(): number {\n  return 42;\n}\n';
    const libPath = path.join(dir, 'src', 'lib.ts');
    fs.writeFileSync(libPath, lib);

    const plan = routeFleetMission({
      mission: 'Add a multiply helper in TypeScript',
      agentId: 'frontend-engineer',
      fileHints: ['src/calc.ts'],
    });
    const run = (content: string): Promise<FleetDispatchReport> =>
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: dir,
        targetFiles: ['src/calc.ts'],
        maxStages: 1,
        deps: {
          synthesize: async () => ({
            text: implementJson([{ path: 'src/calc.ts', content }]),
          }),
        },
      });

    const hallucinatedImport = await run(
      "import { ghost } from './missing-module';\n\n" +
        'export function add(a: number, b: number): number {\n  return a + b;\n}\n',
    );
    assert.equal(hallucinatedImport.passed, false);
    assert.equal(hallucinatedImport.errorCode, 'HALLUCINATED_IMPORT');
    assert.equal(hallucinatedImport.stages[0].grounding?.blocked, true);
    assert.equal(hallucinatedImport.stages[0].grounding?.findings[0].code, 'HALLUCINATED_IMPORT');
    assert.match(hallucinatedImport.stages[0].grounding?.findings[0].file || '', /src\/calc\.ts/);
    assert.deepEqual(hallucinatedImport.filesWritten, []);
    assert.equal(fs.readFileSync(target, 'utf8'), original);

    const phantomCall = await run(
      'export function add(a: number, b: number): number {\n  return realHelper() + a + b;\n}\n',
    );
    assert.equal(phantomCall.passed, false);
    assert.equal(phantomCall.errorCode, 'UNRESOLVED_SYMBOL');
    assert.equal(phantomCall.stages[0].grounding?.blocked, true);
    const finding = phantomCall.stages[0].grounding?.findings[0];
    assert.equal(finding?.code, 'UNRESOLVED_SYMBOL');
    assert.equal(finding?.value, 'realHelper');
    assert.deepEqual(phantomCall.filesWritten, []);
    assert.equal(fs.readFileSync(target, 'utf8'), original);
    assert.equal(fs.readFileSync(libPath, 'utf8'), lib);
  } finally {
    removeDir(dir);
  }
});

test('dispatcher preconditions reject invalid modes, workspaces, targets and advisory-only leads', async () => {
  const root = tempDir('omega-fleet-root-');
  try {
    const workspace = path.join(root, 'ws');
    fs.mkdirSync(path.join(workspace, 'src'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'src', 'calc.ts'), 'export const x = 1;\n');
    const plan = routeFleetMission({
      mission: 'Add multiply helper in TypeScript',
      agentId: 'frontend-engineer',
      fileHints: ['src/calc.ts'],
    });

    await assert.rejects(
      dispatchFleetMission({ plan, mode: 'bogus' as unknown as 'advisory' }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'INVALID_MODE',
    );
    await assert.rejects(
      dispatchFleetMission({ plan, mode: 'implement' }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'WORKSPACE_REQUIRED',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: 'C:/Windows/System32',
        targetFiles: ['src/calc.ts'],
      }),
      (err: unknown) => (err as { code?: string }).code === 'UNSAFE_PATH',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: 'C:relative',
        targetFiles: ['src/calc.ts'],
      }),
      (err: unknown) => (err as { code?: string }).code === 'UNSAFE_PATH',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: path.join(root, 'missing-ws'),
        targetFiles: ['src/calc.ts'],
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'WORKSPACE_NOT_FOUND',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: workspace,
        targetFiles: [],
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'INVALID_TARGET_FILES',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: workspace,
        targetFiles: ['../escape.ts'],
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'UNSAFE_TARGET_PATH',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: workspace,
        targetFiles: ['C:/escape.ts'],
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'UNSAFE_TARGET_PATH',
    );
    await assert.rejects(
      dispatchFleetMission({
        plan,
        mode: 'implement',
        workspaceDir: workspace,
        targetFiles: ['src/missing.ts'],
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'MISSING_TARGET_FILE',
    );

    const advisoryPlan = routeFleetMission({
      mission: 'Design the system architecture in TypeScript',
      agentId: 'software-architect',
    });
    assert.equal(advisoryPlan.squad[0].canImplement, false);
    await assert.rejects(
      dispatchFleetMission({
        plan: advisoryPlan,
        mode: 'implement',
        workspaceDir: workspace,
        targetFiles: ['src/calc.ts'],
        allowedRoots: [root],
      }),
      (err: unknown) => err instanceof FleetDispatchError && err.code === 'AGENT_NOT_IMPLEMENTABLE',
    );

    const advisoryReport = await dispatchFleetMission({
      plan: advisoryPlan,
      mode: 'advisory',
      maxStages: 1,
      deps: { synthesize: async () => ({ text: advisoryJson() }) },
    });
    assert.equal(advisoryReport.passed, true);
    assert.equal(advisoryReport.stages[0].role, 'lead');
    assert.equal(advisoryReport.stages[0].agentId, 'software-architect');
  } finally {
    removeDir(root);
  }
});

test('dispatcher isolates throwing event, audit and phase observers in advisory and implement modes', async () => {
  const root = tempDir('omega-fleet-observer-');
  try {
    const workspace = path.join(root, 'ws');
    fs.mkdirSync(path.join(workspace, 'src'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'src', 'calc.ts'), 'export const x = 1;\n');
    const advisoryPlan = routeFleetMission({
      mission: 'Review TypeScript module for API correctness',
      agentId: 'software-architect',
      fileHints: ['src/notes.ts'],
    });
    const implementPlan = routeFleetMission({
      mission: 'Add multiply helper in TypeScript',
      agentId: 'frontend-engineer',
      fileHints: ['src/calc.ts'],
    });
    const counters = { events: 0, audits: 0, phases: 0 };
    const throwingDeps = {
      synthesize: async (input: FleetSynthesisInput) => {
        if (input.mode === 'implement') {
          return {
            text: implementJson([
              { path: 'src/calc.ts', content: 'export const x = 1;\nexport const multiply = (a: number, b: number) => a * b;\n' },
            ]),
          };
        }
        return { text: advisoryJson({ findings: [] }) };
      },
      onEvent: () => {
        counters.events += 1;
        throw new Error('event observer failure');
      },
      audit: () => {
        counters.audits += 1;
        throw new Error('audit observer failure');
      },
      onPhase: () => {
        counters.phases += 1;
        throw new Error('phase observer failure');
      },
    };

    const advisory = await dispatchFleetMission({
      plan: advisoryPlan,
      mode: 'advisory',
      workspaceDir: workspace,
      maxStages: 1,
      deps: throwingDeps,
    });
    assert.equal(advisory.passed, true);
    assert.equal(advisory.stages.length, 1);
    assert.equal(advisory.stages[0].status, 'completed');

    const implemented = await dispatchFleetMission({
      plan: implementPlan,
      mode: 'implement',
      workspaceDir: workspace,
      targetFiles: ['src/calc.ts'],
      allowedRoots: [root],
      maxStages: 1,
      deps: throwingDeps,
    });
    assert.equal(implemented.passed, true);
    assert.deepEqual(implemented.filesWritten, ['src/calc.ts']);
    assert.equal(implemented.verificationRan, false);
    assert.ok(fs.readFileSync(path.join(workspace, 'src', 'calc.ts'), 'utf8').includes('export const multiply'));
    assert.ok(counters.events >= 4);
    assert.ok(counters.audits >= 4);
    assert.ok(counters.phases >= 4);
  } finally {
    removeDir(root);
  }
});
