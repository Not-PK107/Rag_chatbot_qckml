import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const rootUrl = pathToFileURL(process.cwd() + path.sep).href;

const loaderSource = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const subPath = specifier.slice(2);
    const withExt = subPath.endsWith('.js') ? subPath : subPath + '.js';
    return nextResolve(${JSON.stringify(rootUrl)} + withExt, context);
  }
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const { POST } = await import('../app/api/chat/route.js');
const { invalidateAccessToken } = await import('../lib/zohoAuth.js');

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
  process.env.ZOHO_ACCOUNTS_URL = 'https://accounts.zoho.in';
  process.env.QUICKML_ENDPOINT_URL = 'https://api.catalyst.zoho.in/quickml/rag';
  process.env.QUICKML_ENDPOINT_KEY = 'test-endpoint-key';
  process.env.QUICKML_ENVIRONMENT = 'Development';
  process.env.ORG_ID = '123456789';
  process.env.QUICKML_AGENTIC_ENDPOINT_URL =
    'https://api.catalyst.zoho.in/quickml/agentic';
  process.env.QUICKML_AGENTIC_ENDPOINT_KEY = 'agentic-key';
}

function clearAllEnv() {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

function makeRequest(body, { raw = false } = {}) {
  return new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: raw ? body : JSON.stringify(body),
  });
}

test('POST /api/chat returns 400 on malformed JSON body', async () => {
  const res = await POST(makeRequest('{bad-json', { raw: true }));
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.equal(data.error, 'Invalid JSON request body.');
});

test('POST /api/chat returns 400 on empty, whitespace, oversized, or non-string query', async () => {
  for (const payload of [null, [], {}, { query: '' }, { query: '   ' }, { query: 123 }]) {
    const res = await POST(makeRequest(payload));
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error, 'Please enter a non-empty question.');
  }

  const oversized = await POST(makeRequest({ query: 'x'.repeat(4001) }));
  assert.equal(oversized.status, 400);
  const oversizedData = await oversized.json();
  assert.equal(oversizedData.error, 'Question must be 4000 characters or fewer.');
});

test('POST /api/chat returns 400 QUICKML_ERROR on unsupported mode', async () => {
  setAllValidEnv();
  const res = await POST(makeRequest({ query: 'Hello', mode: 'invalid_mode' }));
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.equal(data.code, 'QUICKML_ERROR');
});

test('POST /api/chat returns 500 CONFIGURATION_ERROR when env vars are missing', async () => {
  clearAllEnv();
  const res = await POST(makeRequest({ query: 'Hello' }));
  assert.equal(res.status, 500);
  const data = await res.json();
  assert.equal(data.code, 'CONFIGURATION_ERROR');
});

test('POST /api/chat returns AUTH_ERROR when Zoho OAuth fails', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: 'invalid_grant' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

  try {
    const res = await POST(makeRequest({ query: 'Hello' }));
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.code, 'AUTH_ERROR');
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('POST /api/chat returns QUICKML_ERROR with upstream status on QuickML failure', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const err = new Error('Timed out');
    err.name = 'TimeoutError';
    throw err;
  };

  try {
    const res = await POST(makeRequest({ query: 'Hello' }));
    assert.equal(res.status, 504);
    const data = await res.json();
    assert.equal(data.code, 'QUICKML_ERROR');
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('POST /api/chat returns 200 with answer, responseType, and mode for both RAG modes', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const isAgentic = url.includes('/agentic');
    return new Response(
      JSON.stringify({
        status: 'success',
        response_type: isAgentic ? 'agentic' : 'rag',
        response: isAgentic ? 'Agentic reply' : 'Standard reply',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    // Default mode when mode is omitted or non-string
    const resDefault = await POST(makeRequest({ query: 'What is Slate?', mode: 42 }));
    assert.equal(resDefault.status, 200);
    assert.deepEqual(await resDefault.json(), {
      answer: 'Standard reply',
      responseType: 'rag',
      mode: 'response_generation',
    });

    const resAgentic = await POST(
      makeRequest({ query: 'Deploy steps?', mode: 'agentic_rag' })
    );
    assert.equal(resAgentic.status, 200);
    assert.deepEqual(await resAgentic.json(), {
      answer: 'Agentic reply',
      responseType: 'agentic',
      mode: 'agentic_rag',
    });
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});
