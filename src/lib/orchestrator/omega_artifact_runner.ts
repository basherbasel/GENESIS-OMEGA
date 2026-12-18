import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

export interface ArtifactVerificationResult {
  ok: boolean;
  checkedFiles: string[];
  executionOutput?: string;
  errorCode?: string;
}

export function verifyAndRunLocalArtifact(
  projectDir: string,
  entryRelativePath: string,
  options: { guard?: MemoryBudgetGuard; timeoutMs?: number; execute?: boolean } = {}
): ArtifactVerificationResult {
  const guard = options.guard ?? new MemoryBudgetGuard();
  guard.assertWithinBudget('artifact_runner_start');

  const resolvedRoot = path.resolve(projectDir);
  const resolvedEntry = path.resolve(resolvedRoot, entryRelativePath);

  if (!resolvedEntry.startsWith(resolvedRoot + path.sep) && resolvedEntry !== resolvedRoot) {
    return { ok: false, checkedFiles: [], errorCode: 'PATH_TRAVERSAL_BLOCKED' };
  }

  if (!fs.existsSync(resolvedEntry)) {
    return { ok: false, checkedFiles: [], errorCode: 'ENTRY_FILE_NOT_FOUND' };
  }

  const content = fs.readFileSync(resolvedEntry, 'utf8');
  guard.assertPayloadSize(content, `entry:${entryRelativePath}`);

  if (!options.execute) {
    return { ok: true, checkedFiles: [entryRelativePath] };
  }

  const ext = path.extname(resolvedEntry).toLowerCase();
  const cmd = ext === '.py' ? 'python' : process.execPath;
  const args = [resolvedEntry];

  const proc = spawnSync(cmd, args, {
    cwd: resolvedRoot,
    timeout: options.timeoutMs ?? 4000,
    encoding: 'utf8',
    windowsHide: true,
  });

  if (proc.error || proc.status !== 0) {
    return {
      ok: false,
      checkedFiles: [entryRelativePath],
      executionOutput: proc.stderr || proc.error?.message || 'Execution failed',
      errorCode: 'ARTIFACT_EXECUTION_FAILED',
    };
  }

  return {
    ok: true,
    checkedFiles: [entryRelativePath],
    executionOutput: (proc.stdout || '').trim(),
  };
}
