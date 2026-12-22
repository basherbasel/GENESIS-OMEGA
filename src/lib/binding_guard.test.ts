import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSecureBinding, InsecureBindingError, isLoopbackHost } from './binding_guard';

test('loopback binds are allowed without a key', () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.doesNotThrow(() => assertSecureBinding('127.0.0.1', undefined));
  assert.doesNotThrow(() => assertSecureBinding('localhost', ''));
});

test('0.0.0.0 without OMEGA_API_KEY fails closed with INSECURE_BINDING', () => {
  assert.throws(
    () => assertSecureBinding('0.0.0.0', undefined),
    (err: unknown) => err instanceof InsecureBindingError && err.code === 'INSECURE_BINDING',
  );
  assert.throws(
    () => assertSecureBinding('0.0.0.0', '   '),
    (err: unknown) => err instanceof InsecureBindingError,
  );
});

test('a non-loopback bind with a key is accepted', () => {
  assert.doesNotThrow(() => assertSecureBinding('0.0.0.0', 'a-long-random-key'));
  assert.equal(isLoopbackHost('0.0.0.0'), false);
});

test('a LAN/host-name bind without OMEGA_API_KEY fails closed and says why', () => {
  for (const host of ['192.168.1.10', '10.0.0.5', 'studio.internal']) {
    assert.equal(isLoopbackHost(host), false, `${host} is not loopback`);
    assert.throws(
      () => assertSecureBinding(host, undefined),
      (err: unknown) =>
        err instanceof InsecureBindingError &&
        err.code === 'INSECURE_BINDING' &&
        // The operator gets an actionable message that carries no secret.
        err.message.includes('OMEGA_API_KEY') &&
        err.message.includes(host),
      `${host} must refuse to bind without a key`,
    );
    assert.doesNotThrow(() => assertSecureBinding(host, 'a-long-random-key'));
  }
});
