import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  assertSafeCommercialTarget,
  buildBlueprintFileMap,
  COMMERCIAL_BLUEPRINT_IDS,
  CommercialSecurityError,
  defaultCommercialWorkspaceRoots,
  listCommercialBlueprints,
  materializeBlueprint,
  sanitizeCommercialChildEnv,
} from './blueprint_factory';
import {
  COMMERCIAL_PHASES,
  decomposeCommercialMission,
  executeMicroTicketPlan,
} from './decomposer';
import {
  COMMERCIAL_CURRENCIES,
  CommercialProposalError,
  generateCommercialProposal,
  URGENCY_MULTIPLIERS,
} from './proposal_engine';

function tempDir(prefix = 'omega-commercial-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 20 });
}

/* --------------------------------- blueprints -------------------------------- */

test('catalog exposes eight diverse, complete commercial blueprints', () => {
  const blueprints = listCommercialBlueprints();
  assert.equal(blueprints.length, 8);
  assert.deepEqual(new Set(blueprints.map((b) => b.id)), new Set(COMMERCIAL_BLUEPRINT_IDS));
  const ecosystems = new Set(blueprints.map((b) => b.ecosystem));
  assert.ok(ecosystems.size >= 3);
  assert.ok(blueprints.some((b) => b.includesHardware));
  assert.ok(blueprints.some((b) => b.includesUi));
  for (const blueprint of blueprints) {
    assert.ok(blueprint.titleAr && blueprint.titleEn && blueprint.descriptionAr && blueprint.descriptionEn);
    assert.ok(blueprint.fileCount >= 6, blueprint.id);
    assert.ok(blueprint.complexity >= 1 && blueprint.complexity <= 5);
    assert.ok(blueprint.entryFile && blueprint.testCommand);
    assert.equal(blueprint.tags.length > 0, true);
  }
});

test('all eight blueprints materialize with valid manifests and runnable starters', () => {
  for (const blueprint of listCommercialBlueprints()) {
    const dir = tempDir(`omega-bp-${blueprint.id}-`);
    try {
      const result = materializeBlueprint({
        blueprintId: blueprint.id,
        targetDir: dir,
        projectName: `Demo ${blueprint.id}`,
        clientName: 'Acme Industries',
      });
      assert.equal(result.blueprintId, blueprint.id);
      assert.equal(result.syntaxGate.ok, true, `${blueprint.id}: ${JSON.stringify(result.syntaxGate.failures)}`);
      assert.equal(result.files.length, blueprint.fileCount);
      assert.ok(result.byteCount > 2000, blueprint.id);

      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as {
        schema: string;
        blueprintId: string;
        files: string[];
        hashes: Record<string, string>;
        clientName: string;
        projectName: string;
      };
      assert.equal(manifest.schema, 'genesis-omega/commercial-blueprint/v1');
      assert.equal(manifest.blueprintId, blueprint.id);
      assert.equal(manifest.clientName, 'Acme Industries');
      assert.ok(manifest.projectName.startsWith('Demo'));
      assert.deepEqual(manifest.files, result.files.filter((file) => file !== 'manifest.json'));
      assert.equal(Object.keys(manifest.hashes).length, result.files.filter((f) => f !== 'manifest.json').length);

      for (const file of manifest.files) {
        const absolute = path.join(dir, ...file.split('/'));
        assert.equal(fs.existsSync(absolute), true, `${blueprint.id}/${file} missing`);
        assert.ok(fs.statSync(absolute).size > 0, `${blueprint.id}/${file} empty`);
        const text = fs.readFileSync(absolute, 'utf8');
        assert.doesNotMatch(text, /TODO|FIXME|XXX:/);
        assert.doesNotMatch(text, /Dockerfile|docker-compose|shell\s*=\s*True/);
        assert.equal(text.includes('{{PROJECT_NAME}}'), false);
        assert.equal(text.includes('{{CLIENT_NAME}}'), false);
      }
      assert.ok(manifest.files.some((f) => f === 'README.md' || f.endsWith('/README.md')));
      assert.ok(manifest.files.some((f) => f.startsWith('test_') || f === 'main.c'));
    } finally {
      removeDir(dir);
    }
  }
});

test('buildBlueprintFileMap is deterministic apart from the manifest timestamp', () => {
  const first = buildBlueprintFileMap('web-saas-rbac', { projectName: 'Alpha', clientName: 'Beta' });
  const second = buildBlueprintFileMap('web-saas-rbac', { projectName: 'Alpha', clientName: 'Beta' });
  assert.deepEqual(Object.keys(first), Object.keys(second));
  for (const file of Object.keys(first)) {
    if (file === 'manifest.json') continue;
    assert.equal(first[file], second[file], file);
  }
});

/* --------------------------------- path guards -------------------------------- */

test('path guard rejects traversal, OS system roots, drive-relative and UNC paths', () => {
  const roots = [tempDir('omega-guard-root-')];
  try {
    const safe = assertSafeCommercialTarget(path.join(roots[0], 'app'), { allowedRoots: roots });
    assert.equal(safe, path.join(roots[0], 'app'));

    const unsafe: string[] = [
      path.join(roots[0], '..', 'escape'),
      'C:\\Windows\\Temp\\evil',
      'C:/Program Files/evil',
      'C:relative-evil',
      '/etc/cron.d/evil',
      '/usr/bin/evil',
      '/System32/evil',
      '\\\\server\\share\\evil',
      '',
    ];
    for (const candidate of unsafe) {
      assert.throws(
        () => assertSafeCommercialTarget(candidate, { allowedRoots: roots }),
        (err: unknown) => err instanceof CommercialSecurityError,
        `expected rejection for ${candidate}`,
      );
    }
    assert.throws(
      () => assertSafeCommercialTarget(path.join(os.tmpdir(), 'outside-all-roots'), { allowedRoots: roots }),
      (err: unknown) => err instanceof CommercialSecurityError && err.code === 'PATH_ESCAPE',
    );
  } finally {
    removeDir(roots[0]);
  }
});

test('path guard rejects symlink escapes and non-empty overwrite attempts', () => {
  const root = tempDir('omega-guard-symlink-');
  const outside = tempDir('omega-guard-outside-');
  try {
    const link = path.join(root, 'link');
    try {
      fs.symlinkSync(outside, link, 'junction');
    } catch {
      // Symlink creation can require elevation on Windows; skip that assertion.
      return;
    }
    assert.throws(
      () => assertSafeCommercialTarget(path.join(link, 'app'), { allowedRoots: [root] }),
      (err: unknown) => err instanceof CommercialSecurityError,
    );

    const target = path.join(root, 'existing');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'keep.txt'), 'keep', 'utf8');
    assert.throws(
      () => materializeBlueprint({ blueprintId: 'web-saas-rbac', targetDir: target, allowedRoots: [root] }),
      (err: unknown) => err instanceof CommercialSecurityError && err.code === 'TARGET_NOT_EMPTY',
    );
  } finally {
    removeDir(root);
    removeDir(outside);
  }
});

test('default roots include the studio workspace and the OS temp directory', () => {
  const roots = defaultCommercialWorkspaceRoots();
  assert.ok(roots.some((root) => root.includes('workspaces')));
  assert.ok(roots.some((root) => path.resolve(root) === path.resolve(os.tmpdir())));
});

test('child process environment is stripped of every credential-shaped variable', () => {
  const safe = sanitizeCommercialChildEnv({
    PATH: '/usr/bin',
    OMEGA_API_KEY: 'x',
    GITHUB_TOKEN: 'x',
    DB_SECRET: 'x',
    USER_PASSWORD: 'x',
    CREDENTIAL_STORE: 'x',
    AUTH_HEADER: 'x',
    OMEGA_LOCAL_FIRST: '1',
  });
  assert.equal(safe.PATH, '/usr/bin');
  assert.equal(safe.OMEGA_LOCAL_FIRST, '1');
  for (const key of Object.keys(safe)) {
    assert.doesNotMatch(key.toUpperCase(), /API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH/);
  }
});

/* ---------------------------------- proposal ---------------------------------- */

test('proposal pricing is deterministic and supports EGP, USD and SAR', () => {
  const input = {
    clientName: 'Acme Industries',
    projectTitle: 'Fleet telemetry platform',
    rawBrief: 'multi-tenant auth with dashboard, serial telemetry, crc audit and offline delta sync',
    blueprintId: 'hardware-serial-protocol-lab',
    currency: 'USD' as const,
    urgency: 'standard' as const,
  };
  const usd = generateCommercialProposal(input);
  const again = generateCommercialProposal(input);
  assert.equal(usd.id, again.id);
  assert.deepEqual(usd.pricing, again.pricing);
  assert.deepEqual(COMMERCIAL_CURRENCIES, ['EGP', 'USD', 'SAR']);

  const egp = generateCommercialProposal({ ...input, currency: 'EGP' });
  const sar = generateCommercialProposal({ ...input, currency: 'SAR' });
  assert.equal(egp.pricing.currency, 'EGP');
  assert.equal(sar.pricing.currency, 'SAR');
  assert.ok(egp.pricing.total > sar.pricing.total);
  assert.ok(sar.pricing.total > usd.pricing.total);
  assert.match(egp.markdown, /EGP [\d,]+/);
  assert.match(sar.markdown, /SAR [\d,]+/);
  assert.match(usd.markdown, /USD [\d,]+/);
  assert.equal(usd.milestones.reduce((sum, ms) => sum + ms.amount, 0), usd.pricing.total);
  assert.ok(usd.analysis.signals.length >= 3);
  assert.equal(usd.analysis.hardwareComplexity, 'high');
});

test('urgency multipliers increase price and payment terms adapt', () => {
  const base = {
    clientName: 'Acme',
    projectTitle: 'Commerce engine',
    rawBrief: 'inventory webhooks, sku stock, reorder alerts and margin analytics',
    blueprintId: 'ecommerce-inventory-sync',
    currency: 'SAR' as const,
  };
  const standard = generateCommercialProposal({ ...base, urgency: 'standard' });
  const accelerated = generateCommercialProposal({ ...base, urgency: 'accelerated' });
  const critical = generateCommercialProposal({ ...base, urgency: 'critical' });
  assert.equal(standard.pricing.urgencyMultiplier, URGENCY_MULTIPLIERS.standard);
  assert.ok(accelerated.pricing.total > standard.pricing.total);
  assert.ok(critical.pricing.total > accelerated.pricing.total);
  assert.equal(critical.paymentTermsEn[0].startsWith('50%'), true);
  assert.equal(standard.paymentTermsAr[0].startsWith('٣٠٪'), true);
});

test('proposal markdown is bilingual and covers all commercial sections', () => {
  const proposal = generateCommercialProposal({
    clientName: 'عميل المستقبل',
    projectTitle: 'منصة التزامن',
    rawBrief: 'offline delta sync with token auth, rate limiting and openapi contract',
    blueprintId: 'mobile-offline-sync-backend',
    currency: 'EGP',
    urgency: 'accelerated',
  });
  for (const section of [
    'ملخص تنفيذي', 'نطاق العمل', 'المعمارية', 'مراحل التسليم', 'ضمانات الأمان والجودة', 'شروط الدفع',
    'Executive Summary', 'Scope of Work', 'System Architecture', 'Delivery Milestones',
    'Security & Quality Guarantees', 'Payment Terms',
  ]) {
    assert.ok(proposal.markdown.includes(section), `missing section: ${section}`);
  }
  assert.match(proposal.markdownAr, /[\u0600-\u06FF]/);
  assert.match(proposal.markdownEn, /[A-Za-z]{4,}/);
  assert.equal(proposal.markdown.includes('\n\n---\n\n'), true);
  assert.ok('structured' in proposal);
  assert.equal((proposal.structured['blueprintId'] as string), 'mobile-offline-sync-backend');
});

test('proposal rejects invalid currency, urgency and empty briefs', () => {
  const base = {
    clientName: 'Acme', projectTitle: 'Demo', rawBrief: 'a sufficiently long engineering brief',
    blueprintId: 'web-saas-rbac', currency: 'EGP' as const, urgency: 'standard' as const,
  };
  assert.throws(() => generateCommercialProposal({ ...base, currency: 'EUR' as never }), CommercialProposalError);
  assert.throws(() => generateCommercialProposal({ ...base, urgency: 'instant' as never }), CommercialProposalError);
  assert.throws(() => generateCommercialProposal({ ...base, rawBrief: 'short' }), CommercialProposalError);
});

/* -------------------------------- decomposer --------------------------------- */

test('mission DAG decomposes into four ordered phases of 1-to-3-file slices', () => {
  for (const blueprint of listCommercialBlueprints()) {
    const plan = decomposeCommercialMission({
      brief: `Build ${blueprint.titleEn} with ${blueprint.tags.join(', ')}`,
      blueprintId: blueprint.id,
      targetLang: 'ar',
      filesPerSlice: 3,
    });
    assert.deepEqual(plan.phases.map((phase) => phase.id), COMMERCIAL_PHASES);
    assert.ok(plan.tickets.length >= 4, blueprint.id);
    assert.ok(plan.maxPromptChars <= 6_000);

    const seen = new Set<string>();
    const ids = new Set(plan.tickets.map((ticket) => ticket.id));
    for (const ticket of plan.tickets) {
      assert.ok(ticket.files.length >= 1 && ticket.files.length <= 3, `${ticket.id}: ${ticket.files.length}`);
      assert.ok(ids.has(ticket.id));
      for (const file of ticket.files) {
        assert.equal(seen.has(file), false, `${blueprint.id}: duplicate slice file ${file}`);
        seen.add(file);
      }
      for (const dependency of ticket.dependsOn) {
        assert.ok(ids.has(dependency));
        assert.ok(plan.tickets.findIndex((item) => item.id === dependency) < plan.tickets.findIndex((item) => item.id === ticket.id));
      }
      assert.ok(ticket.prompt.length > 200 && ticket.prompt.length <= 6_000);
      assert.ok(ticket.contextChars > 0);
      for (const file of ticket.files) assert.ok(ticket.prompt.includes(file) || ticket.prompt.length === 6_000);
    }
    assert.equal(seen.size, blueprint.fileCount);
    for (const phase of plan.phases) assert.ok(phase.ticketIds.length >= 1, `${blueprint.id}: ${phase.id}`);
  }
});

test('decomposition is deterministic for identical inputs', () => {
  const input = { brief: 'build a secure offline sync engine', blueprintId: 'mobile-offline-sync-backend', targetLang: 'en' };
  const first = decomposeCommercialMission(input);
  const second = decomposeCommercialMission(input);
  assert.equal(first.id, second.id);
  assert.deepEqual(first.tickets, second.tickets);
  assert.deepEqual(first.phases, second.phases);
});

test('micro-ticket plan executes all slices with syntax and import gates (dry run)', async () => {
  const dir = tempDir('omega-exec-dry-');
  try {
    const events: string[] = [];
    const audit: string[] = [];
    const plan = decomposeCommercialMission({
      brief: 'deliver a multi-tenant SaaS with RBAC and subscription billing',
      blueprintId: 'web-saas-rbac',
      targetLang: 'ar',
    });
    const report = await executeMicroTicketPlan({
      workspaceDir: dir,
      plan,
      autoRun: false,
      deps: {
        onEvent: (event) => events.push(event.ticketId),
        audit: (entry) => audit.push(entry.action),
      },
    });
    assert.equal(report.passed, true, report.errorDetail);
    assert.equal(report.results.length, plan.tickets.length);
    assert.equal(report.filesWritten.length, plan.totalFiles);
    assert.deepEqual(events, plan.tickets.map((ticket) => ticket.id));
    assert.ok(audit.includes('commercial.plan_complete'));
    for (const result of report.results) {
      assert.equal(result.status, 'applied');
      assert.equal(result.syntaxGate.ok, true);
      assert.ok(result.grounding);
      assert.equal(result.grounding!.blocked, false, result.grounding!.findings[0]?.detail);
    }
    assert.equal(fs.existsSync(path.join(dir, 'README.md')), true);
    assert.equal(fs.existsSync(path.join(dir, 'manifest.json')), true);
  } finally {
    removeDir(dir);
  }
});

test('autoRun uses the local synthesis boundary and fails closed on model errors', async () => {
  const dir = tempDir('omega-exec-fail-');
  try {
    const plan = decomposeCommercialMission({
      brief: 'build an embedded controller with watchdog and ring buffer',
      blueprintId: 'embedded-mcu-firmware',
      targetLang: 'en',
    });
    let calls = 0;
    const report = await executeMicroTicketPlan({
      workspaceDir: dir,
      plan,
      autoRun: true,
      deps: {
        synthesize: async () => {
          calls += 1;
          return { text: '', error: 'model offline', errorCode: 'MODEL_NOT_FOUND' };
        },
      },
    });
    assert.equal(report.passed, false);
    assert.equal(report.errorCode, 'MODEL_NOT_FOUND');
    assert.equal(calls, 1);
    assert.equal(report.results.length, 0);
    assert.equal(report.errorDetail, 'model offline');
  } finally {
    removeDir(dir);
  }
});

test('autoRun accepts strict file batches and stops at the unscoped-file guard', async () => {
  const dir = tempDir('omega-exec-parse-');
  try {
    const plan = decomposeCommercialMission({
      brief: 'local AI workflow automation with a durable job queue',
      blueprintId: 'local-ai-automation-agent',
      targetLang: 'en',
    });
    const starter = buildBlueprintFileMap('local-ai-automation-agent', { projectName: 'Demo', clientName: 'Acme' });
    const report = await executeMicroTicketPlan({
      workspaceDir: dir,
      plan,
      autoRun: true,
      deps: {
        synthesize: async ({ ticket }) => ({
          text: JSON.stringify({
            architectureSummary: `slice ${ticket.id}`,
            files: ticket.files.map((file) => ({ path: file, content: starter[file] })),
          }),
        }),
      },
    });
    assert.equal(report.passed, true, `${report.errorCode}: ${report.errorDetail}`);
    assert.equal(report.results.length, plan.tickets.length);
    assert.equal(report.filesWritten.length, plan.totalFiles);

    const badDir = tempDir('omega-exec-unscoped-');
    try {
      const badPlan = decomposeCommercialMission({
        brief: 'local AI workflow automation with a durable job queue',
        blueprintId: 'local-ai-automation-agent',
        targetLang: 'en',
      });
      const badReport = await executeMicroTicketPlan({
        workspaceDir: badDir,
        plan: badPlan,
        autoRun: true,
        deps: {
          synthesize: async () => ({
            text: JSON.stringify({ files: [{ path: '../evil.py', content: 'bad' }] }),
          }),
        },
      });
      assert.equal(badReport.passed, false);
      assert.equal(badReport.results.length, 0);
    } finally {
      removeDir(badDir);
    }
  } finally {
    removeDir(dir);
  }
});
