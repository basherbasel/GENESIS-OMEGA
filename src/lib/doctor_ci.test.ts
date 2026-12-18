import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

test('doctor --ci enforces portable gates and reports host-only gates as skipped', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'scripts/doctor.ts', '--ci'],
    { encoding: 'utf8', timeout: 60_000 },
  );
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  assert.equal(result.status, 0, output);
  assert.match(output, /CI mode/);
  assert.match(output, /\[—\] \| llama-cli \/ Ollama runtime/);
  assert.match(output, /Secret scan\s+\| SECRETS_OK findings=0/);
  assert.match(output, /critical: \d+\/\d+ passed · \d+ skipped in CI/);
});

test('doctor default mode keeps host-only gates enforced', () => {
  // Strip the host toolchain from PATH so the test is deterministic on dev
  // machines and clean CI runners alike: default mode must fail closed rather
  // than silently skipping the missing llama-cli/Ollama and local-model gates.
  const emptyPath = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-doctor-nopath-'));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env };
    const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') || 'PATH';
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'path' && key !== pathKey) delete env[key];
    }
    env[pathKey] = emptyPath;

    const result = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/doctor.ts'], {
      encoding: 'utf8',
      timeout: 60_000,
      env,
    });
    const output = `${result.stdout || ''}${result.stderr || ''}`;
    assert.equal(result.status, 1, output);
    assert.match(output, /llama-cli \/ Ollama runtime\s+\| none found/);
    assert.match(output, /Local model qwen2\.5-coder:1\.5b\s+\| qwen2\.5-coder:1\.5b missing/);
    assert.doesNotMatch(output, /skipped in CI/);
    const counts = /critical: (\d+)\/(\d+) passed/.exec(output);
    assert.ok(counts, output);
    assert.ok(Number(counts[1]) < Number(counts[2]), output);
  } finally {
    fs.rmSync(emptyPath, { recursive: true, force: true });
  }
});
