/**
 * HTTP contract tests for the extracted session guard (src/lib/api_auth.ts).
 *
 * Proves, over a real socket:
 *   - missing key  -> enforcement is off and every route answers 200;
 *   - invalid key  -> login 401 and cookie-less access 401 (never 500);
 *   - valid key    -> login 200 issues an HttpOnly cookie that unlocks the API,
 *                     logout rotates the session so the old cookie dies;
 *   - the raw key never appears in any response body;
 * plus the non-loopback binding rule covered by binding_guard.test.ts.
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';

import { createApiAuth } from './api_auth';

const KEY = 'omega-test-key-2026';

let baseUrl = '';
let closeServer: () => Promise<void> = () => Promise.resolve();

/** Fresh app per configuration: auth on or off, behind a real listener. */
async function bootAuth(getApiKey: () => string): Promise<void> {
  const app = express();
  app.use(express.json());
  const auth = createApiAuth({ getApiKey });
  app.use(auth.middleware);
  app.get('/api/auth/status', auth.statusHandler);
  app.post('/api/auth/login', auth.loginHandler);
  app.post('/api/auth/logout', auth.logoutHandler);
  app.get('/api/protected', (_req, res) => res.json({ ok: true, area: 'protected' }));

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  closeServer = () =>
    new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

async function get(path: string, cookie?: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${path}`, { headers: cookie ? { cookie } : {} });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function post(
  path: string,
  payload: unknown,
  cookie?: string,
): Promise<{ status: number; body: Record<string, unknown>; setCookie: string | null }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(payload),
  });
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
    setCookie: res.headers.get('set-cookie'),
  };
}

test('missing key: enforcement is off, login reports authRequired=false', async () => {
  await bootAuth(() => '');
  try {
    const status = await get('/api/auth/status');
    assert.equal(status.status, 200);
    assert.deepEqual(status.body, { authRequired: false, authenticated: true });

    const protectedRes = await get('/api/protected');
    assert.equal(protectedRes.status, 200, 'no key means no gate');
    assert.equal(protectedRes.body.area, 'protected');

    const login = await post('/api/auth/login', { apiKey: 'anything' });
    assert.equal(login.status, 200);
    assert.deepEqual(login.body, { ok: true, authRequired: false });
    assert.equal(login.setCookie, null, 'no session is issued without a configured key');
  } finally {
    await closeServer();
  }
});

test('invalid key: login 401, cookie-less access 401, key never echoed', async () => {
  await bootAuth(() => KEY);
  try {
    const status = await get('/api/auth/status');
    assert.equal(status.status, 200);
    assert.deepEqual(status.body, { authRequired: true, authenticated: false });

    const wrong = await post('/api/auth/login', { apiKey: 'not-the-key' });
    assert.equal(wrong.status, 401);
    assert.ok(!JSON.stringify(wrong.body).includes(KEY));
    assert.equal(wrong.setCookie, null, 'no session cookie on failure');

    const blocked = await get('/api/protected');
    assert.equal(blocked.status, 401, 'protected API rejects missing credentials');
    assert.equal(blocked.body.authRequired, true);
    assert.ok(!JSON.stringify(blocked.body).includes(KEY));

    // A forged cookie is rejected exactly like no cookie.
    const forged = await get('/api/protected', 'omega_session=deadbeefdeadbeef');
    assert.equal(forged.status, 401);

    // Non-API paths stay reachable (static assets are not gated).
    const health = await get('/api/auth/status');
    assert.equal(health.status, 200, 'the status route itself is public');
  } finally {
    await closeServer();
  }
});

test('valid key: login 200 unlocks the API, logout rotates the session', async () => {
  await bootAuth(() => KEY);
  try {
    const login = await post('/api/auth/login', { apiKey: KEY });
    assert.equal(login.status, 200);
    assert.deepEqual(login.body, { ok: true, authRequired: true });
    assert.ok(login.setCookie, 'a session cookie is issued');
    assert.match(login.setCookie ?? '', /omega_session=/);
    assert.match(login.setCookie ?? '', /HttpOnly/);
    assert.match(login.setCookie ?? '', /SameSite=Strict/);
    assert.ok(!login.setCookie?.includes(KEY), 'the raw key is never set as a cookie');

    const cookie = (login.setCookie ?? '').split(';')[0];
    const unlocked = await get('/api/protected', cookie);
    assert.equal(unlocked.status, 200, 'the issued cookie unlocks protected routes');
    assert.equal(unlocked.body.area, 'protected');

    const status = await get('/api/auth/status', cookie);
    assert.deepEqual(status.body, { authRequired: true, authenticated: true });

    // Logout is protected: without the session cookie it is rejected outright.
    const anonymousLogout = await post('/api/auth/logout', {});
    assert.equal(anonymousLogout.status, 401, 'logout needs a valid session');

    const logout = await post('/api/auth/logout', {}, cookie);
    assert.equal(logout.status, 200);
    const afterLogout = await get('/api/protected', cookie);
    assert.equal(afterLogout.status, 401, 'the old cookie dies when the session rotates');
  } finally {
    await closeServer();
  }
});

test('throttle: repeated bad logins end in 429, not an endless 401 oracle', async () => {
  await bootAuth(() => KEY);
  try {
    let last = 0;
    for (let i = 0; i < 10; i += 1) {
      const res = await post('/api/auth/login', { apiKey: `guess-${i}` });
      last = res.status;
      assert.ok(res.status === 401 || res.status === 429, `unexpected ${res.status}`);
    }
    assert.equal(last, 429, 'the per-client throttle engages after repeated failures');
  } finally {
    await closeServer();
  }
});
