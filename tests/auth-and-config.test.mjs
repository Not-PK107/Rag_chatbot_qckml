import test from 'node:test';
import assert from 'node:assert/strict';
import { getConfig, ConfigurationError } from '../lib/config.js';
import {
  getAccessToken,
  invalidateAccessToken,
  ZohoAuthError,
} from '../lib/zohoAuth.js';

const ENV_KEYS = [
  'ZOHO_CLIENT_ID',
  'ZOHO_CLIENT_SECRET',
  'ZOHO_REFRESH_TOKEN',
  'ZOHO_ACCOUNTS_URL',
  'QUICKML_ENDPOINT_URL',
  'QUICKML_ENDPOINT_KEY',
  'QUICKML_ENVIRONMENT',
  'ORG_ID',
  'CATALYST_ORG_ID',
  'QUICKML_AGENTIC_ENDPOINT_URL',
  'QUICKML_AGENTIC_ENDPOINT_KEY',
];

function setAllValidEnv() {
  process.env.ZOHO_CLIENT_ID = 'test-client-id';
  process.env.ZOHO_CLIENT_SECRET = 'super-secret-value';
  process.env.ZOHO_REFRESH_TOKEN = 'test-refresh-token';
  process.env.ZOHO_ACCOUNTS_URL = 'https://accounts.zoho.in/';
  process.env.QUICKML_ENDPOINT_URL = 'https://api.catalyst.zoho.in/quickml/rag';
  process.env.QUICKML_ENDPOINT_KEY = 'test-endpoint-key';
  process.env.QUICKML_ENVIRONMENT = 'Development';
  process.env.ORG_ID = '123456789';
}

function clearAllEnv() {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

test('getConfig throws ConfigurationError when env vars are missing and never leaks secrets', () => {
  clearAllEnv();
  process.env.ZOHO_CLIENT_SECRET = 'do-not-leak-me';

  assert.throws(
    () => getConfig(),
    (err) => {
      assert.ok(err instanceof ConfigurationError);
      assert.ok(err.missingKeys.includes('ZOHO_CLIENT_ID'));
      assert.ok(!err.message.includes('do-not-leak-me'));
      return true;
    }
  );
});

test('getConfig trims values and strips trailing slash from ZOHO_ACCOUNTS_URL', () => {
  setAllValidEnv();
  const cfg = getConfig();
  assert.equal(cfg.zoho.accountsUrl, 'https://accounts.zoho.in');
  assert.equal(cfg.quickml.environment, 'Development');
  assert.equal(cfg.catalyst.orgId, '123456789');
});

test('getAccessToken caches token and deduplicates concurrent refreshes', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    fetchCount += 1;
    assert.equal(url, 'https://accounts.zoho.in/oauth/v2/token');
    assert.equal(options.method, 'POST');
    assert.ok(options.body.includes('grant_type=refresh_token'));
    return new Response(
      JSON.stringify({ access_token: 'mock-token-1', expires_in: 3600 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const [t1, t2] = await Promise.all([getAccessToken(), getAccessToken()]);
    assert.equal(t1, 'mock-token-1');
    assert.equal(t2, 'mock-token-1');
    assert.equal(fetchCount, 1);

    const t3 = await getAccessToken();
    assert.equal(t3, 'mock-token-1');
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('getAccessToken throws ZohoAuthError on invalid OAuth credentials without leaking secrets', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: 'invalid_client' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

  try {
    await assert.rejects(
      () => getAccessToken(),
      (err) => {
        assert.ok(err instanceof ZohoAuthError);
        assert.ok(err.message.includes('invalid_client'));
        assert.ok(!err.message.includes('super-secret-value'));
        assert.ok(!err.message.includes('test-refresh-token'));
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('getConfig rejects browser execution when window is defined', () => {
  setAllValidEnv();
  const hadWindow = 'window' in globalThis;
  const prevWindow = globalThis.window;
  globalThis.window = {};
  try {
    assert.throws(
      () => getConfig(),
      (err) => err instanceof ConfigurationError
    );
  } finally {
    if (hadWindow) {
      globalThis.window = prevWindow;
    } else {
      delete globalThis.window;
    }
  }
});

test('getConfig treats whitespace-only env vars as missing and strips multiple trailing slashes', () => {
  setAllValidEnv();
  process.env.ZOHO_CLIENT_ID = '   ';
  assert.throws(
    () => getConfig(),
    (err) =>
      err instanceof ConfigurationError &&
      err.missingKeys.includes('ZOHO_CLIENT_ID')
  );

  setAllValidEnv();
  process.env.ZOHO_ACCOUNTS_URL = '  https://accounts.zoho.com///  ';
  const cfg = getConfig();
  assert.equal(cfg.zoho.accountsUrl, 'https://accounts.zoho.com');
  assert.ok(Object.isFrozen(cfg));
  assert.ok(Object.isFrozen(cfg.zoho));
  assert.ok(Object.isFrozen(cfg.quickml));
  assert.ok(Object.isFrozen(cfg.catalyst));
});

test('getConfig supports CATALYST_ORG_ID fallback and prefers ORG_ID when both are set', () => {
  setAllValidEnv();
  delete process.env.ORG_ID;
  process.env.CATALYST_ORG_ID = 'catalyst-org-fallback';
  assert.equal(getConfig().catalyst.orgId, 'catalyst-org-fallback');

  process.env.ORG_ID = 'primary-org-id';
  assert.equal(getConfig().catalyst.orgId, 'primary-org-id');
});

test('getConfig validates agentic env vars only when requireAgentic is true', () => {
  setAllValidEnv();
  delete process.env.QUICKML_AGENTIC_ENDPOINT_URL;
  delete process.env.QUICKML_AGENTIC_ENDPOINT_KEY;

  assert.doesNotThrow(() => getConfig({ requireAgentic: false }));
  assert.throws(
    () => getConfig({ requireAgentic: true }),
    (err) =>
      err instanceof ConfigurationError &&
      err.missingKeys.includes('QUICKML_AGENTIC_ENDPOINT_URL') &&
      err.missingKeys.includes('QUICKML_AGENTIC_ENDPOINT_KEY')
  );
});

test('getAccessToken forceRefresh bypasses valid cached token', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  let callCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    callCount += 1;
    return new Response(
      JSON.stringify({ access_token: `token-${callCount}`, expires_in: 3600 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    assert.equal(await getAccessToken(), 'token-1');
    assert.equal(await getAccessToken(), 'token-1');
    assert.equal(await getAccessToken({ forceRefresh: true }), 'token-2');
    assert.equal(callCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('getAccessToken refreshes token when within 60s expiry buffer and handles invalid expires_in', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  let callCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    callCount += 1;
    const expiresIn = callCount === 1 ? 30 : 0;
    return new Response(
      JSON.stringify({ access_token: `token-${callCount}`, expires_in: expiresIn }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    // expires_in: 30 is inside the 60s buffer, so the second call must refresh
    assert.equal(await getAccessToken(), 'token-1');
    assert.equal(await getAccessToken(), 'token-2');
    // expires_in: 0 falls back to 3600s default TTL, so the third call uses cache
    assert.equal(await getAccessToken(), 'token-2');
    assert.equal(callCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('getAccessToken handles network, timeout, non-JSON, and missing access_token errors and resets in-flight state', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  let scenario = 'network';
  globalThis.fetch = async () => {
    if (scenario === 'network') {
      throw new Error('ECONNREFUSED');
    }
    if (scenario === 'timeout') {
      const err = new Error('Timed out');
      err.name = 'TimeoutError';
      throw err;
    }
    if (scenario === 'non-json') {
      return new Response('<html>502 Bad Gateway</html>', { status: 502 });
    }
    if (scenario === 'missing-token') {
      return new Response(JSON.stringify({ expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({ access_token: 'recovered-token', expires_in: 3600 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    await assert.rejects(
      () => getAccessToken(),
      (err) => err instanceof ZohoAuthError && err.statusCode === 502
    );

    scenario = 'timeout';
    await assert.rejects(
      () => getAccessToken(),
      (err) => err instanceof ZohoAuthError && err.statusCode === 504
    );

    scenario = 'non-json';
    await assert.rejects(
      () => getAccessToken(),
      (err) => err instanceof ZohoAuthError && err.statusCode === 502
    );

    scenario = 'missing-token';
    await assert.rejects(
      () => getAccessToken(),
      (err) => err instanceof ZohoAuthError && err.statusCode === 401
    );

    // Must recover on subsequent call after previous failures
    scenario = 'ok';
    assert.equal(await getAccessToken(), 'recovered-token');
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('getConfig returns cached instance when env is unchanged and refreshes when env changes', () => {
  setAllValidEnv();
  const cfg1 = getConfig();
  const cfg2 = getConfig();
  assert.equal(cfg1, cfg2);

  process.env.ORG_ID = '987654321';
  const cfg3 = getConfig();
  assert.notEqual(cfg1, cfg3);
  assert.equal(cfg3.catalyst.orgId, '987654321');
});
