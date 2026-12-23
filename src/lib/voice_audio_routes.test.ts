/**
 * HTTP contract tests for the cached voice audio surface (voice_audio_routes.ts).
 *
 * Success path: a cached WAV is served with immutable, sniff-proof headers.
 * Rejection paths: an unknown file, a non-wav name and a path-traversal
 * attempt all collapse to the same 404 (no file content ever leaks).
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';

import { registerVoiceAudioRoutes } from './voice_audio_routes';

const WAV_BYTES = Buffer.from('RIFFfake-wave-payload', 'utf8');
const CACHED = 'a'.repeat(64) + '.wav';

let baseUrl = '';
let cacheDir = '';
let closeServer: () => Promise<void> = () => Promise.resolve();

before(async () => {
  cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-audio-'));
  fs.writeFileSync(path.join(cacheDir, CACHED), WAV_BYTES);

  const app = express();
  registerVoiceAudioRoutes(app, { getCacheDir: () => cacheDir });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  closeServer = () =>
    new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

after(async () => {
  await closeServer();
  fs.rmSync(cacheDir, { recursive: true, force: true });
});

test('a cached WAV is served with immutable, sniff-proof headers', async () => {
  const res = await fetch(`${baseUrl}/api/voice/audio/${CACHED}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/wav');
  assert.equal(res.headers.get('content-length'), String(WAV_BYTES.length));
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const body = Buffer.from(await res.arrayBuffer());
  assert.deepEqual(body, WAV_BYTES, 'the exact cached bytes are returned');
});

test('an unknown filename is a plain 404', async () => {
  const res = await fetch(`${baseUrl}/api/voice/audio/${'b'.repeat(64)}.wav`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'audio_not_found' });
});

test('non-wav names and path traversal are refused before any file access', async () => {
  for (const bad of ['notes.txt', '..', '%2e%2e%2fsecret.wav', `..%2F..%2F${CACHED}`]) {
    const res = await fetch(`${baseUrl}/api/voice/audio/${bad}`);
    assert.equal(res.status, 404, `"${bad}" must not resolve to a file`);
    if (res.headers.get('content-type')?.includes('application/json')) {
      // The route itself answered: its404 body is the stable machine code.
      assert.deepEqual(await res.json(), { error: 'audio_not_found' });
    }
    // A URL the client/Express normalized before routing still ends as a 404
    // with an HTML body from Express's default handler — never file content.
  }
});
