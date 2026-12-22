/**
 * CI closure report — turns `src/lib/support/ci_closure.ts` into an operator
 * command for the macOS sandbox loop.
 *
 * Reads the real commit history from git and the real threat model document,
 * combines them with a JSON export of the CI runs, then prints the checklist.
 * Exits 0 only when the loop is closed (green `verify` + `verify-macos-sandbox`
 * at or after `346cf00` and the read gap documented).
 *
 * Usage:
 *   npx tsx scripts/ci_closure_report.ts
 *   npx tsx scripts/ci_closure_report.ts --runs data/ci-runs.json
 *   npx tsx scripts/ci_closure_report.ts --runs data/ci-runs.json --md data/exports/ci-closure.md
 *
 * `--runs` file format (one entry per CI job run):
 *   [ { "job": "verify", "commit": "346cf00", "conclusion": "success", "runId": "9001" } ]
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ciClosureToMarkdown,
  evaluateCiClosure,
  REQUIRED_CI_JOBS,
  type CiRunRecord,
} from '../src/lib/support/ci_closure';

const MAX_HISTORY = 500;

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

function readCommitHistory(root: string): string[] {
  const result = spawnSync('git', ['rev-list', '--reverse', `--max-count=${MAX_HISTORY}`, 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) throw new Error(`git is unavailable: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`git rev-list failed: ${(result.stderr || '').trim()}`);
  const history = (result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((commit) => commit.slice(0, 7));
  if (history.length === 0) throw new Error('git rev-list returned no commits');
  return history;
}

function readRuns(root: string, runsPath: string | undefined): CiRunRecord[] {
  if (!runsPath) return [];
  const target = path.resolve(root, runsPath);
  if (!fs.existsSync(target)) {
    throw new Error(`runs file not found: ${target} (export the CI runs first)`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (error) {
    throw new Error(`runs file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(parsed)) throw new Error('runs file must be a JSON array');

  return parsed.map((item, index) => {
    const record = item as Record<string, unknown>;
    const job = String(record.job ?? '');
    if (!(REQUIRED_CI_JOBS as readonly string[]).includes(job)) {
      throw new Error(`runs[${index}].job must be one of ${REQUIRED_CI_JOBS.join(', ')} (got "${job}")`);
    }
    const conclusion = String(record.conclusion ?? '');
    if (!['success', 'failure', 'cancelled', 'skipped'].includes(conclusion)) {
      throw new Error(`runs[${index}].conclusion is invalid: "${conclusion}"`);
    }
    return {
      job: job as CiRunRecord['job'],
      commit: String(record.commit ?? ''),
      conclusion: conclusion as CiRunRecord['conclusion'],
      ...(record.runId ? { runId: String(record.runId) } : {}),
      ...(record.url ? { url: String(record.url) } : {}),
    };
  });
}

function main(): void {
  const root = findProjectRoot();
  const runsPath = optionValue('--runs');
  const mdPath = optionValue('--md');

  const history = readCommitHistory(root);
  const runs = readRuns(root, runsPath);
  const threatModelPath = path.join(root, 'docs', 'sandbox-threat-model.md');
  if (!fs.existsSync(threatModelPath)) throw new Error(`missing ${threatModelPath}`);
  const threatModelDoc = fs.readFileSync(threatModelPath, 'utf8');

  const report = evaluateCiClosure({ commitHistory: history, runs, threatModelDoc });
  const markdown = ciClosureToMarkdown(report);

  console.log(markdown);
  console.log(`history commits examined: ${history.length} (oldest ${history[0]}, newest ${history[history.length - 1]})`);
  console.log(`ci runs supplied: ${runs.length}${runsPath ? ` from ${runsPath}` : ' (none — pass --runs <file>)'}`);
  console.log('');
  console.log(report.closed ? 'CI_CLOSURE_CLOSED' : `CI_CLOSURE_OPEN ${report.blockers.join(' | ')}`);

  if (mdPath) {
    const target = path.resolve(root, mdPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, markdown, 'utf8');
    console.log(`report: ${target}`);
  }

  process.exitCode = report.closed ? 0 : 1;
}

try {
  main();
} catch (error) {
  console.error(`CI_CLOSURE_FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
