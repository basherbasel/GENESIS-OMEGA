import fs from 'node:fs';
import path from 'node:path';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';
import { scanTaintFlows } from '../security/taint_scanner.js';
import { runSecurityBreaker } from './omega_company_engine.js';

export interface WorkspaceVerificationReport {
  ok: boolean;
  projectDir: string;
  scannedFiles: number;
  totalBytes: number;
  securityFindingsCount: number;
  taintFindingsCount: number;
  issues: string[];
  rssBytes: number;
}

function collectFiles(rootDir: string, currentDir: string, acc: string[], symlinks: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (entry.isSymbolicLink()) {
      symlinks.push(rel);
      continue;
    }
    if (entry.isDirectory()) {
      collectFiles(rootDir, full, acc, symlinks);
    } else if (entry.isFile()) {
      acc.push(rel);
    }
  }
}

export function verifyGeneratedWorkspace(
  projectDir: string,
  guard: MemoryBudgetGuard = new MemoryBudgetGuard()
): WorkspaceVerificationReport {
  const snap = guard.assertWithinBudget('workspace_verify_start');
  const resolved = path.resolve(projectDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    return {
      ok: false,
      projectDir: resolved,
      scannedFiles: 0,
      totalBytes: 0,
      securityFindingsCount: 0,
      taintFindingsCount: 0,
      issues: ['Project directory does not exist.'],
      rssBytes: snap.rssBytes,
    };
  }

  const relFiles: string[] = [];
  const symlinks: string[] = [];
  collectFiles(resolved, resolved, relFiles, symlinks);

  const filePayload: Array<{ path: string; content: string }> = [];
  const fileMap: Record<string, string> = {};
  const issues: string[] = [];
  let totalBytes = 0;

  for (const sym of symlinks) {
    issues.push(`[symlink_blocked] ${sym}: symbolic links are forbidden in generated workspaces`);
  }

  for (const rel of relFiles) {
    if (rel === 'BUILD_REPORT.json') continue;
    const full = path.join(resolved, rel);
    const content = fs.readFileSync(full, 'utf8');
    const bytes = Buffer.byteLength(content, 'utf8');
    totalBytes += bytes;
    if (bytes > guard.maxPayloadBytes) {
      issues.push(`File exceeds payload limit: ${rel} (${bytes} bytes)`);
    }
    filePayload.push({ path: rel, content });
    fileMap[rel] = content;
  }

  const findings = runSecurityBreaker(filePayload);
  for (const f of findings) {
    issues.push(`[${f.category}] ${f.file}: ${f.evidence}`);
  }

  const taintFindings = scanTaintFlows(fileMap);
  for (const t of taintFindings) {
    issues.push(`[${t.cweId}] ${t.file}:${t.line}: ${t.source} -> ${t.sink}`);
  }

  return {
    ok: issues.length === 0 && relFiles.length > 0,
    projectDir: resolved,
    scannedFiles: filePayload.length,
    totalBytes,
    securityFindingsCount: findings.length + taintFindings.length,
    taintFindingsCount: taintFindings.length,
    issues,
    rssBytes: guard.snapshot().rssBytes,
  };
}
