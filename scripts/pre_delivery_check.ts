/**
 * Pre-delivery readiness gate — run before any client handover.
 *
 * Aggregates the four checks that must all be green for a release:
 * `check` (lint + unit tests + secret scan + doctor), `build`, `e2e` and a
 * dedicated `secrets` scan. Prints a doctor-style table, optionally exports the
 * report as Markdown/JSON, and exits 0 only when the build is ready.
 *
 * Usage:
 *   npx tsx scripts/pre_delivery_check.ts
 *   npx tsx scripts/pre_delivery_check.ts --json data/exports/pre-delivery.json
 *   npx tsx scripts/pre_delivery_check.ts --md data/exports/pre-delivery.md
 *   npx tsx scripts/pre_delivery_check.ts --only check,secrets --fail-fast
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PRE_DELIVERY_STAGES,
  preDeliveryToMarkdown,
  runPreDeliveryCheck,
  type PreDeliveryStage,
  type PreDeliveryStageId,
  type StageResult,
} from '../src/lib/support/pre_delivery';

const MAX_DETAIL_CHARS = 400;
const STAGE_TIMEOUT_MS = 45 * 60 * 1_000;

function findProjectRoot(): string {
  let current = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (fs.existsSync(path.join(current, 'package.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error('could not locate the project root (package.json not found)');
}

function optionValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value`);
  return value;
}

function tail(text: string, max: number): string {
  const lines = String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const joined = lines.slice(-3).join(' · ');
  return joined.slice(0, max) || 'no output';
}

/**
 * Builds one shell string. A single string (rather than `args` + `shell:true`)
 * keeps quoting explicit and avoids Node's shell-args deprecation; the stage
 * commands are fixed literals, so no user input is ever interpolated.
 */
function shellCommand(stage: PreDeliveryStage): string {
  const quote = (value: string): string => (/[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value);
  return stage.command.map(quote).join(' ');
}

function runStage(root: string, stage: PreDeliveryStage): { ok: boolean; detail: string; exitCode?: number | null } {
  const result = spawnSync(shellCommand(stage), {
    cwd: root,
    encoding: 'utf8',
    shell: true,
    timeout: STAGE_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: '0' },
  });

  if (result.error) {
    return { ok: false, detail: `spawn failed: ${result.error.message}`, exitCode: null };
  }
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const ok = result.status === 0;
  return {
    ok,
    detail: ok ? tail(output, MAX_DETAIL_CHARS) : `exit ${result.status} — ${tail(output, MAX_DETAIL_CHARS)}`,
    exitCode: result.status,
  };
}

function parseOnly(value: string | undefined): PreDeliveryStageId[] | undefined {
  if (!value) return undefined;
  const ids = value.split(',').map((item) => item.trim()).filter(Boolean);
  if (ids.length === 0) throw new Error('--only requires at least one stage id');
  return ids as PreDeliveryStageId[];
}

function main(): void {
  const root = findProjectRoot();
  const jsonPath = optionValue('--json');
  const mdPath = optionValue('--md');
  const stages = parseOnly(optionValue('--only'));
  const failFast = process.argv.includes('--fail-fast');

  const report = runPreDeliveryCheck({ run: (stage) => runStage(root, stage) }, { stages, failFast });

  console.log('GENESIS-OMEGA — pre-delivery readiness');
  console.log('[✓/✗] | Stage | Command | Duration | Details');
  for (const result of report.results as StageResult[]) {
    const mark = result.ok ? '✓' : '✗';
    console.log(
      `[${mark}] | ${result.id} | ${result.command.join(' ')} | ${(result.durationMs / 1_000).toFixed(1)}s | ${result.detail}`,
    );
  }
  const notRun = report.blockers.filter((item) => item.startsWith('STAGE_NOT_RUN:'));
  for (const blocker of notRun) console.log(`[—] | ${blocker.split(':')[1]} | not run | — | deselected core stage`);

  console.log('');
  console.log(report.ready ? 'PRE_DELIVERY_READY' : `PRE_DELIVERY_BLOCKED ${report.blockers.join(' | ')}`);

  if (jsonPath) {
    const target = path.resolve(root, jsonPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`report: ${target}`);
  }
  if (mdPath) {
    const target = path.resolve(root, mdPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, preDeliveryToMarkdown(report), 'utf8');
    console.log(`report: ${target}`);
  }

  console.log('');
  console.log(`stages selected: ${stages ? stages.join(', ') : PRE_DELIVERY_STAGES.map((stage) => stage.id).join(', ')}`);
  process.exitCode = report.ready ? 0 : 1;
}

try {
  main();
} catch (error) {
  console.error(`PRE_DELIVERY_FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
