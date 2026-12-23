/**
 * HTTP contract tests for the extracted model catalog surface (model_routes.ts).
 *
 * Success paths: catalog listing with installed flags, probe refresh.
 * Rejection paths: unknown catalog id -> 400, a failing download -> 400.
 * The download step is injected, so no test ever reaches the real Ollama
 * pull endpoint (and the real one stays gated by OMEGA_ALLOW_MODEL_PULL).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';

import { registerModelRoutes, type ModelRouteDeps } from './model_routes';
import type { OllamaStatus } from './ollama_client';
import { LOCAL_CODING_MODELS } from './local_models';
import type { GovernorStats } from './types';

const fakeGovernor = { profile: 'balanced', availableRamGb: 16 } as unknown as GovernorStats;
const baseStatus: OllamaStatus = {
  online: true,
  baseUrl: 'http://127.0.0.1:11434',
  models: ['qwen2.5-coder:1.5b'],
  checkedAt: '2026-12-23T00:00:00.000Z',
};

let baseUrl = '';
let closeServer: () => Promise<void> = () => Promise.resolve();
let probeCalls = 0;

async function boot(overrides: Partial<ModelRouteDeps> = {}): Promise<void> {
  probeCalls = 0;
  const app = express();
  app.use(express.json());
  let current: OllamaStatus = baseStatus;
  registerModelRoutes(app, {
    getLocalModelStatus: () => current,
    refreshLocalModelStatus: async () => {
      probeCalls += 1;
      current = { ...current, checkedAt: '2026-12-23T01:00:00.000Z' };
      return current;
    },
    getGovernorStats: () => fakeGovernor,
    ...overrides,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  closeServer = () =>
    new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

async function post(path: string, payload: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

test('GET /api/models lists the catalog with installed flags', async () => {
  await boot();
  try {
    const res = await fetch(`${baseUrl}/api/models`);
    const body = (await res.json()) as {
      runtime: string;
      status: OllamaStatus;
      catalog: Array<{ id: string; installed: boolean }>;
      recommended: Record<string, string>;
    };
    assert.equal(res.status, 200);
    assert.equal(body.runtime, 'ollama');
    assert.deepEqual(body.status.models, baseStatus.models);
    assert.equal(body.catalog.length, LOCAL_CODING_MODELS.length, 'every catalog entry is served');
    assert.ok(body.catalog.some((m) => m.id === 'qwen2.5-coder:1.5b' && m.installed), 'installed flag is true');
    assert.ok(body.catalog.some((m) => !m.installed), 'missing models stay visible and uninstalled');
    assert.ok(Object.keys(body.recommended).length > 0, 'recommended routing is included');
  } finally {
    await closeServer();
  }
});

test('POST /api/models/probe refreshes and returns the new status', async () => {
  await boot();
  try {
    const { status, body } = await post('/api/models/probe', {});
    assert.equal(status, 200);
    assert.equal(probeCalls, 1, 'exactly one re-detection ran');
    assert.ok(String((body as { checkedAt: string }).checkedAt).includes('01:00:00'), 'the fresh timestamp is served');
  } finally {
    await closeServer();
  }
});

test('POST /api/models/pull rejects an unknown id with 400 and the catalog', async () => {
  await boot({ pullModel: async () => ({ ok: true }) });
  try {
    const { status, body } = await post('/api/models/pull', { id: 'not-a-model' });
    assert.equal(status, 400, 'unknown ids never reach the download step');
    assert.ok(String(body.error).length > 0);
    assert.ok(Array.isArray(body.available), 'the caller is told what exists');
    assert.equal((body.available as string[]).length, LOCAL_CODING_MODELS.length);
    assert.equal(probeCalls, 0, 'a rejected pull does not re-probe');
  } finally {
    await closeServer();
  }
});

test('POST /api/models/pull surfaces a failed download as 400', async () => {
  await boot({ pullModel: async () => ({ ok: false, error: 'pull disabled — set OMEGA_ALLOW_MODEL_PULL=1' }) });
  try {
    const { status, body } = await post('/api/models/pull', { id: 'qwen2.5-coder:1.5b' });
    assert.equal(status, 400);
    assert.match(String(body.error), /OMEGA_ALLOW_MODEL_PULL/);
    assert.equal(probeCalls, 0, 'a failed pull does not pretend to refresh');
  } finally {
    await closeServer();
  }
});

test('POST /api/models/pull succeeds and refreshes on an accepted download', async () => {
  const pulled: string[] = [];
  await boot({
    pullModel: async (id) => {
      pulled.push(id);
      return { ok: true };
    },
  });
  try {
    const { status, body } = await post('/api/models/pull', { id: 'qwen2.5-coder:1.5b' });
    assert.equal(status, 200);
    assert.deepEqual(pulled, ['qwen2.5-coder:1.5b'], 'the requested catalog id is what gets pulled');
    assert.equal(body.pulled, 'qwen2.5-coder:1.5b');
    assert.equal(probeCalls, 1, 'status is re-probed after a successful pull');
    assert.ok((body.status as OllamaStatus).checkedAt.includes('01:00:00'));
  } finally {
    await closeServer();
  }
});
