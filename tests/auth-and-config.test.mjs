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
