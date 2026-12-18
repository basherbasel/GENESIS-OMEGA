import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runFullAutonomousPipeline } from './omega_full_pipeline_cli.js';

test('runFullAutonomousPipeline plans, builds, verifies and writes BUILD_REPORT.json offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-full-'));
  try {
    const res = runFullAutonomousPipeline({
      kind: 'project',
      name: 'apex-local',
      idea: 'Full offline autonomous multi-language suite',
      languages: ['TypeScript', 'Python', 'C++', 'Rust', 'SQL', 'ARM64 Assembly'],
      outputRootDir: tmpRoot,
    });

    assert.equal(res.status, 'VERIFIED_END_TO_END');
    assert.ok('verification' in res && res.verification.ok === true);
    assert.ok('verification' in res && fs.existsSync(path.join(res.verification.projectDir, 'BUILD_REPORT.json')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
