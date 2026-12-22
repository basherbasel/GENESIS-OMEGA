/**
 * Cloud-fallback policy tests (src/lib/gemini_fallback.ts).
 *
 * Proves the three governance properties:
 *  (a) the fallback is never enabled by default — a present key alone is not
 *      enough, and no client (i.e. no network-capable object) is constructed;
 *  (b) explicit activation yields the consistent `source: "gemini-fallback"`
 *      egress tag on every response envelope;
 *  (c) the disabled path fails closed with a safe body that never contains
 *      key material, and provider errors are redacted before they are shown.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GEMINI_FALLBACK_SOURCE,
  cloudEgressTag,
  createGeminiClient,
  geminiFallbackDisabledBody,
  geminiFallbackStatus,
  isGeminiFallbackEnabled,
  safeGeminiError,
} from './gemini_fallback';

const KEY = 'AIza-super-secret-key-that-must-never-leak';

test('(a) with no key the fallback is disabled and no client is built', () => {
  const env: NodeJS.ProcessEnv = {};
  assert.deepEqual(geminiFallbackStatus(env), {
    configured: false,
    enabled: false,
    reason: 'missing-key',
  });
  assert.equal(isGeminiFallbackEnabled(env), false);
  assert.equal(createGeminiClient(env), null);
});

test('(a) a present key alone never enables the fallback (explicit opt-in required)', () => {
  const env: NodeJS.ProcessEnv = { GEMINI_API_KEY: KEY };
  const status = geminiFallbackStatus(env);
  assert.equal(status.configured, true, 'key presence is reported as configured');
  assert.equal(status.enabled, false, 'configured must not equal enabled');
  assert.equal(status.reason, 'opt-in-required');
  assert.equal(isGeminiFallbackEnabled(env), false);
  assert.equal(createGeminiClient(env), null, 'no client object exists without opt-in');
});

test('(a) only the exact OMEGA_GEMINI_FALLBACK=1 opt-in enables the path', () => {
  for (const flag of ['', '0', 'false', 'yes', '2']) {
    const env: NodeJS.ProcessEnv = { GEMINI_API_KEY: KEY, OMEGA_GEMINI_FALLBACK: flag };
    assert.equal(isGeminiFallbackEnabled(env), false, `flag "${flag}" must not enable`);
    assert.equal(createGeminiClient(env), null);
  }
  const enabled: NodeJS.ProcessEnv = { GEMINI_API_KEY: KEY, OMEGA_GEMINI_FALLBACK: '1' };
  assert.equal(isGeminiFallbackEnabled(enabled), true);
  assert.equal(geminiFallbackStatus(enabled).reason, 'ready');
  const client = createGeminiClient(enabled);
  assert.ok(client, 'explicit opt-in constructs the client (construction makes no network call)');
});

test('(b) the egress tag is the single, consistent cloud marker', () => {
  assert.equal(GEMINI_FALLBACK_SOURCE, 'gemini-fallback');
  assert.deepEqual(cloudEgressTag(), { source: 'gemini-fallback' });
  // Response envelopes spread this tag verbatim; keep it stable.
  const envelope = { engine: 'gemini-neural-cloud', ...cloudEgressTag() };
  assert.equal(envelope.source, 'gemini-fallback');
});

test('(c) the disabled path fails closed with a safe, machine-readable body', () => {
  const missing = geminiFallbackDisabledBody({ GEMINI_API_KEY: '' });
  assert.equal(missing.code, 'GEMINI_FALLBACK_DISABLED');
  assert.equal(missing.reason, 'missing-key');
  assert.ok(missing.error.includes('GEMINI_API_KEY'));

  const optedOut = geminiFallbackDisabledBody({ GEMINI_API_KEY: KEY, OMEGA_GEMINI_FALLBACK: '0' });
  assert.equal(optedOut.code, 'GEMINI_FALLBACK_DISABLED');
  assert.equal(optedOut.reason, 'opt-in-required');
  assert.ok(optedOut.error.includes('OMEGA_GEMINI_FALLBACK'));

  for (const body of [missing, optedOut]) {
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes(KEY), 'the key must never appear in an error body');
    assert.ok(!serialized.includes('AIza'), 'no key-shaped prefix may leak');
  }
});

test('(c) provider errors are redacted before logging or responding', () => {
  const env: NodeJS.ProcessEnv = { GEMINI_API_KEY: KEY };
  const leaked = new Error(`Request failed: url contained key ${KEY}`);
  assert.equal(safeGeminiError(leaked, env), 'Request failed: url contained key [REDACTED]');
  assert.ok(!safeGeminiError(leaked, env).includes(KEY));
  // Ordinary messages pass through untouched, and an absent key is a no-op.
  assert.equal(safeGeminiError(new Error('quota exceeded'), env), 'quota exceeded');
  assert.equal(safeGeminiError(`key=${KEY}`, {}), `key=${KEY}`);
  assert.equal(safeGeminiError(undefined, env), '');
});

test('the live environment keeps the fallback disabled by default', () => {
  // The suite runs with whatever the host exports; if a key happens to be set
  // without the opt-in flag the path must still be closed.
  const status = geminiFallbackStatus(process.env);
  if (!process.env.OMEGA_GEMINI_FALLBACK || process.env.OMEGA_GEMINI_FALLBACK !== '1') {
    assert.equal(status.enabled, false, 'without OMEGA_GEMINI_FALLBACK=1 the path is closed');
  }
  assert.equal(createGeminiClient(process.env) !== null, status.enabled);
});
