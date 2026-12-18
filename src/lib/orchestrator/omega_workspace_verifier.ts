import fs from 'node:fs';
import path from 'node:path';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';
import { runSecurityBreaker } from './omega_company_engine.js';

export interface WorkspaceVerificationReport {
  ok: boolean;
  projectDir: string;
  scannedFiles: number;
  totalBytes: number;
  securityFindingsCount: number;
  issues: string[];
  rssBytes: number;
}

function collectFiles(rootDir: string, currentDir: string, acc: string[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rootDir, full, acc);
    } else if (entry.isFile()) {
      acc.push(path.relative(rootDir, full).replace(/\\/g, '/'));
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
      issues: ['Project directory does not exist.'],
      rssBytes: snap.rssBytes,
    };
  }

  const relFiles: string[] = [];
  collectFiles(resolved, resolved, relFiles);

  const filePayload: Array<{ path: string; content: string }> = [];
  const issues: string[] = [];
  let totalBytes = 0;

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
  }

  const findings = runSecurityBreaker(filePayload);
  for (const f of findings) {
    issues.push(`[${f.category}] ${f.file}: ${f.evidence}`);
  }

  return {
    ok: issues.length === 0 && relFiles.length > 0,
    projectDir: resolved,
    scannedFiles: filePayload.length,
    totalBytes,
    securityFindingsCount: findings.length,
    issues,
    rssBytes: guard.snapshot().rssBytes,
  };
}
