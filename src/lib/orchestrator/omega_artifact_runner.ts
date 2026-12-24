import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { spawnIsolated } from '../os_sandbox.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

export interface ArtifactVerificationResult {
  ok: boolean;
  checkedFiles: string[];
  runtime?: string;
  isolated?: boolean;
  executionOutput?: string;
  errorCode?: string;
}

function sanitizedChildEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_REPORTER;
  delete env.GEMINI_API_KEY;
  delete env.OMEGA_API_KEY;
  return env;
}

function resolveTsxLoaderUrl(): string | null {
  try {
    return pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  } catch {
    return null;
  }
}

interface ExecSpec {
  runtime: string;
  steps: Array<{ cmd: string; args: string[] }>;
  cleanupPaths?: string[];
}

function buildExecutionSpec(resolvedEntry: string): ExecSpec | null {
  const ext = path.extname(resolvedEntry).toLowerCase();
  const exeExt = process.platform === 'win32' ? '.exe' : '';

  switch (ext) {
    case '.py':
      return { runtime: 'python', steps: [{ cmd: 'python', args: [resolvedEntry] }] };
    case '.js':
    case '.mjs':
    case '.cjs':
      return { runtime: 'node', steps: [{ cmd: process.execPath, args: [resolvedEntry] }] };
    case '.ts':
    case '.mts': {
      const tsxUrl = resolveTsxLoaderUrl();
      if (!tsxUrl) return null;
      return { runtime: 'tsx', steps: [{ cmd: process.execPath, args: ['--import', tsxUrl, resolvedEntry] }] };
    }
    case '.dart':
      return { runtime: 'dart', steps: [{ cmd: 'dart', args: ['--enable-asserts', resolvedEntry] }] };
    case '.go':
      return { runtime: 'go', steps: [{ cmd: 'go', args: ['run', resolvedEntry] }] };
    case '.rb':
      return { runtime: 'ruby', steps: [{ cmd: 'ruby', args: [resolvedEntry] }] };
    case '.php':
      return { runtime: 'php', steps: [{ cmd: 'php', args: [resolvedEntry] }] };
    case '.lua':
      return { runtime: 'lua', steps: [{ cmd: 'lua', args: [resolvedEntry] }] };
    case '.ps1':
      return { runtime: 'pwsh', steps: [{ cmd: 'pwsh', args: ['-NoProfile', '-File', resolvedEntry] }] };
    case '.sh':
      return { runtime: 'sh', steps: [{ cmd: 'sh', args: [resolvedEntry] }] };
    case '.c': {
      const outBin = path.join(os.tmpdir(), `omega-c-${process.pid}-${Date.now()}${exeExt}`);
      return {
        runtime: 'c',
        steps: [
          { cmd: 'gcc', args: ['-O2', '-std=c17', '-Wall', resolvedEntry, '-o', outBin] },
          { cmd: outBin, args: [] },
        ],
        cleanupPaths: [outBin],
      };
    }
    case '.cpp':
    case '.cc': {
      const outBin = path.join(os.tmpdir(), `omega-cpp-${process.pid}-${Date.now()}${exeExt}`);
      return {
        runtime: 'cpp',
        steps: [
          { cmd: 'g++', args: ['-O2', '-std=c++20', '-Wall', resolvedEntry, '-o', outBin] },
          { cmd: outBin, args: [] },
        ],
        cleanupPaths: [outBin],
      };
    }
    case '.rs': {
      const outBin = path.join(os.tmpdir(), `omega-rs-${process.pid}-${Date.now()}${exeExt}`);
      return {
        runtime: 'rust',
        steps: [
          { cmd: 'rustc', args: [resolvedEntry, '-o', outBin] },
          { cmd: outBin, args: [] },
        ],
        cleanupPaths: [outBin],
      };
    }
    default:
      return null;
  }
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

  if (fs.lstatSync(resolvedEntry).isSymbolicLink()) {
    return { ok: false, checkedFiles: [], errorCode: 'SYMLINK_BLOCKED' };
  }

  const content = fs.readFileSync(resolvedEntry, 'utf8');
  guard.assertPayloadSize(content, `entry:${entryRelativePath}`);

  if (!options.execute) {
    return { ok: true, checkedFiles: [entryRelativePath] };
  }

  const spec = buildExecutionSpec(resolvedEntry);
  if (!spec) {
    return {
      ok: false,
      checkedFiles: [entryRelativePath],
      errorCode: 'UNSUPPORTED_ARTIFACT_RUNTIME',
    };
  }

  const timeout = options.timeoutMs ?? 8000;
  const env = sanitizedChildEnv();
  let lastStdout = '';

  try {
    for (const step of spec.steps) {
      const proc = spawnSync(step.cmd, step.args, {
        cwd: resolvedRoot,
        timeout,
        encoding: 'utf8',
        env,
        windowsHide: true,
      });

      if (proc.error) {
        const code = (proc.error as NodeJS.ErrnoException).code;
        return {
          ok: false,
          checkedFiles: [entryRelativePath],
          runtime: spec.runtime,
          executionOutput: proc.error.message,
          errorCode: code === 'ENOENT' ? 'RUNTIME_NOT_INSTALLED' : 'ARTIFACT_EXECUTION_FAILED',
        };
      }

      if (proc.status !== 0) {
        return {
          ok: false,
          checkedFiles: [entryRelativePath],
          runtime: spec.runtime,
          executionOutput: (proc.stderr || proc.stdout || 'Execution failed').trim(),
          errorCode: 'ARTIFACT_EXECUTION_FAILED',
        };
      }
      lastStdout = (proc.stdout || '').trim();
    }

    return {
      ok: true,
      checkedFiles: [entryRelativePath],
      runtime: spec.runtime,
      executionOutput: lastStdout,
    };
  } finally {
    for (const p of spec.cleanupPaths || []) {
      try {
        if (fs.existsSync(p)) fs.rmSync(p, { force: true });
      } catch {
        // Best-effort cleanup of compiled temporary binary.
      }
    }
  }
}

/**
 * Executes a generated local artifact inside an OS-isolated sandbox (`network: 'isolated'`).
 * Fails closed with `SANDBOX_UNAVAILABLE` if OS isolation is unavailable on the host.
 */
export async function verifyAndRunLocalArtifactIsolated(
  projectDir: string,
  entryRelativePath: string,
  options: { guard?: MemoryBudgetGuard; timeoutMs?: number; execute?: boolean } = {}
): Promise<ArtifactVerificationResult> {
  const guard = options.guard ?? new MemoryBudgetGuard();
  guard.assertWithinBudget('artifact_runner_isolated_start');

  const resolvedRoot = path.resolve(projectDir);
  const resolvedEntry = path.resolve(resolvedRoot, entryRelativePath);

  if (!resolvedEntry.startsWith(resolvedRoot + path.sep) && resolvedEntry !== resolvedRoot) {
    return { ok: false, checkedFiles: [], isolated: true, errorCode: 'PATH_TRAVERSAL_BLOCKED' };
  }
  if (!fs.existsSync(resolvedEntry)) {
    return { ok: false, checkedFiles: [], isolated: true, errorCode: 'ENTRY_FILE_NOT_FOUND' };
  }
  if (fs.lstatSync(resolvedEntry).isSymbolicLink()) {
    return { ok: false, checkedFiles: [], isolated: true, errorCode: 'SYMLINK_BLOCKED' };
  }

  const content = fs.readFileSync(resolvedEntry, 'utf8');
  guard.assertPayloadSize(content, `entry:${entryRelativePath}`);

  if (!options.execute) {
    return { ok: true, checkedFiles: [entryRelativePath], isolated: true };
  }

  const spec = buildExecutionSpec(resolvedEntry);
  if (!spec) {
    return {
      ok: false,
      checkedFiles: [entryRelativePath],
      isolated: true,
      errorCode: 'UNSUPPORTED_ARTIFACT_RUNTIME',
    };
  }

  const timeout = options.timeoutMs ?? 8000;
  const env = sanitizedChildEnv();
  let lastStdout = '';

  try {
    for (const step of spec.steps) {
      let isolated;
      try {
        isolated = await spawnIsolated(step.cmd, step.args, resolvedRoot, env, {
          network: 'isolated',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const errCode = (err as { code?: string } | null)?.code;
        const isUnavailable =
          errCode === 'SANDBOX_UNAVAILABLE' ||
          msg.includes('SANDBOX_UNAVAILABLE') ||
          msg.includes('ACCESS_DENIED');
        return {
          ok: false,
          checkedFiles: [entryRelativePath],
          runtime: spec.runtime,
          isolated: true,
          executionOutput: msg,
          errorCode: isUnavailable ? 'SANDBOX_UNAVAILABLE' : 'ARTIFACT_EXECUTION_FAILED',
        };
      }

      try {
        const exitCode = await new Promise<number>((resolve) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              try {
                isolated.supervisor.kill();
              } catch {
                // ignore kill error
              }
              resolve(124);
            }
          }, timeout);
          isolated.supervisor.once('close', (code) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(typeof code === 'number' ? code : 1);
            }
          });
          isolated.supervisor.once('error', () => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(1);
            }
          });
        });

        const stdout = fs.existsSync(isolated.stdoutFile)
          ? fs.readFileSync(isolated.stdoutFile, 'utf8').trim()
          : '';
        const stderr = fs.existsSync(isolated.stderrFile)
          ? fs.readFileSync(isolated.stderrFile, 'utf8').trim()
          : '';

        if (exitCode !== 0) {
          return {
            ok: false,
            checkedFiles: [entryRelativePath],
            runtime: spec.runtime,
            isolated: true,
            executionOutput: stderr || stdout || `Exited with code ${exitCode}`,
            errorCode: exitCode === 124 ? 'ARTIFACT_TIMEOUT' : 'ARTIFACT_EXECUTION_FAILED',
          };
        }
        lastStdout = stdout;
      } finally {
        try {
          if (isolated.tempDir && fs.existsSync(isolated.tempDir)) {
            fs.rmSync(isolated.tempDir, { recursive: true, force: true });
          }
        } catch {
          // Best-effort cleanup of sandbox temp dir.
        }
      }
    }

    return {
      ok: true,
      checkedFiles: [entryRelativePath],
      runtime: spec.runtime,
      isolated: true,
      executionOutput: lastStdout,
    };
  } finally {
    for (const p of spec.cleanupPaths || []) {
      try {
        if (fs.existsSync(p)) fs.rmSync(p, { force: true });
      } catch {
        // Best-effort cleanup of compiled temporary binary.
      }
    }
  }
}
