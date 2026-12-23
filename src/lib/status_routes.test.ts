/**
 * HTTP contract tests for the extracted status surface (status_routes.ts).
 *
 * Success paths: the full payload contract, injected runtime figures and the
 * capability mapping. Rejection/failure path: this route is a pure read with
 * no input to reject — its failure behaviour is expressed through the
 * injected state instead (missing STT config -> browser-speech-api, disabled
 * cloud -> deterministic-nlu), which is asserted below.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';

import type { OllamaStatus } from './ollama_client';
import { registerStatusRoutes, type StatusRouteDeps, type StatusTotals } from './status_routes';
import type { GovernorStats, NeuralTtsStatus } from './types';

const fakeGovernor = { profile: 'balanced', availableRamGb: 16 } as unknown as GovernorStats;
const fakePiper = { offline_neural_ready: true, bilingual_ready: true } as unknown as NeuralTtsStatus;
const fakeOllama: OllamaStatus = {
  online: true,
  baseUrl: 'http://127.0.0.1:11434',
  version: '0.40.25',
  models: ['qwen2.5-coder:1.5b', 'omega-auditor:latest'],
  checkedAt: '2026-12-23T00:00:00.000Z',
};
const totals: StatusTotals = { projects: 16, verified: 15, vaultRules: 4, activeWatches: 1 };

let baseUrl = '';
let closeServer: () => Promise<void> = () => Promise.resolve();

async function boot(deps: Partial<StatusRouteDeps>): Promise<void> {
  const app = express();
  registerStatusRoutes(app, {
    getGovernorStats: () => fakeGovernor,
    getLocalModelStatus: () => fakeOllama,
    getPiperStatus: () => fakePiper,
    getOfflineSttConfig: () => ({ engine: 'vosk-ar' }),
    getTotals: () => totals,
    isLocalFirst: () => false,
    ...deps,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  closeServer = () =>
    new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

interface StatusBody {
  governor: GovernorStats;
  activeRouting: Record<string, string>;
  availableModels: Array<{ id: string; installed: boolean }>;
  ecosystemsCount: number;
  geminiConfigured: boolean;
  geminiFallback: { enabled: boolean; reason: string };
  localModels: { online: boolean; installedCount: number; catalogCount: number; localFirst: boolean; installed: string[] };
  voice: { offline_stt_ready: boolean; offline_stt_engine: string | null; bilingual_tts: boolean };
  capabilities: { ttsModel: string; cognitiveModel: string; transcribeModel: string; sbomSpec: string };
  totals: StatusTotals;
}

async function getStatus(): Promise<{ status: number; body: StatusBody }> {
  const res = await fetch(`${baseUrl}/api/status`);
  return { status: res.status, body: (await res.json()) as StatusBody };
}

test('GET /api/status returns the complete contract with injected figures', async () => {
  await boot({});
  try {
    const { status, body } = await getStatus();
    assert.equal(status, 200);
    assert.deepEqual(body.totals, totals, 'totals come from the injected store view');
    assert.equal(body.localModels.online, true);
    assert.equal(body.localModels.installedCount, 2);
    assert.ok(body.localModels.catalogCount > 0, 'the catalog count is reported');
    assert.deepEqual(body.localModels.installed, fakeOllama.models);
    assert.equal(body.localModels.localFirst, false);
    assert.equal(body.ecosystemsCount > 0, true);
    assert.ok(Array.isArray(body.availableModels) && body.availableModels.length > 0);
    assert.ok(
      body.availableModels.some((m) => m.installed),
      'installed flags reflect the injected Ollama probe',
    );
    assert.equal(body.voice.offline_stt_ready, true);
    assert.equal(body.voice.offline_stt_engine, 'vosk-ar');
    assert.equal(body.voice.bilingual_tts, true);
    assert.equal(body.governor.profile, fakeGovernor.profile);
    assert.ok(Object.keys(body.activeRouting).length > 0, 'active routing is resolved');
  } finally {
    await closeServer();
  }
});

test('cloud fallback state is reported as disabled unless explicitly enabled', async () => {
  await boot({});
  try {
    const { body } = await getStatus();
    // The suite runs without OMEGA_GEMINI_FALLBACK=1, so the path must be closed.
    assert.equal(body.geminiFallback.enabled, false);
    assert.ok(['missing-key', 'opt-in-required'].includes(body.geminiFallback.reason));
    assert.equal(body.capabilities.cognitiveModel, 'deterministic-nlu', 'no cloud capability while disabled');
    assert.equal(body.capabilities.ttsModel, 'piper-offline-neural', 'local Piper wins when ready');
  } finally {
    await closeServer();
  }
});

test('capabilities degrade exactly like the runtime state they describe', async () => {
  await boot({
    getPiperStatus: () => ({ offline_neural_ready: false, bilingual_ready: false }) as unknown as NeuralTtsStatus,
    getOfflineSttConfig: () => null,
  });
  try {
    const { body } = await getStatus();
    assert.equal(body.capabilities.ttsModel, 'web-speech-fallback', 'no Piper and no cloud -> browser speech');
    assert.equal(body.capabilities.transcribeModel, 'browser-speech-api', 'no offline STT config -> browser API');
    assert.equal(body.voice.offline_stt_ready, false);
    assert.equal(body.voice.offline_stt_engine, null);
  } finally {
    await closeServer();
  }
});
