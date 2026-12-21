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

const { GET } = await import('../app/api/documents/route.js');
const { getConfig, ConfigurationError } = await import('../lib/config.js');
const {
  getEndpointDocuments,
  parseEndpointDocumentsResponse,
  QuickMLError,
} = await import('../lib/quickml.js');
const { invalidateAccessToken } = await import('../lib/zohoAuth.js');

const ENV_KEYS = [
  'ZOHO_CLIENT_ID',
  'ZOHO_CLIENT_SECRET',
  'ZOHO_REFRESH_TOKEN',
  'ZOHO_ACCOUNTS_URL',
  'QUICKML_API_BASE_URL',
  'QUICKML_ENDPOINT_ID',
  'QUICKML_AGENTIC_ENDPOINT_ID',
  'QUICKML_PROJECT_ID',
  'ORG_ID',
  'CATALYST_ORG_ID',
];

function setDocumentsEnv({ withOrg = true } = {}) {
  process.env.ZOHO_CLIENT_ID = 'test-client-id';
  process.env.ZOHO_CLIENT_SECRET = 'super-secret-value';
  process.env.ZOHO_REFRESH_TOKEN = 'test-refresh-token';
  process.env.ZOHO_ACCOUNTS_URL = 'https://accounts.zoho.in';
  process.env.QUICKML_API_BASE_URL = 'https://api.catalyst.zoho.in/';
  process.env.QUICKML_ENDPOINT_ID = 'endpoint-123';
  process.env.QUICKML_PROJECT_ID = '89157000000190001';
  if (withOrg) {
    process.env.ORG_ID = '60092590338';
  } else {
    delete process.env.ORG_ID;
    delete process.env.CATALYST_ORG_ID;
  }
}

function clearDocumentsEnv() {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

function makeRequest() {
  return new Request('http://localhost/api/documents', { method: 'GET' });
}

test('getConfig({ requireDocuments: true }) validates document env vars and strips trailing slash', () => {
  clearDocumentsEnv();
  assert.throws(
    () => getConfig({ requireDocuments: true }),
    (err) =>
      err instanceof ConfigurationError &&
      err.missingKeys.includes('QUICKML_API_BASE_URL') &&
      err.missingKeys.includes('QUICKML_ENDPOINT_ID') &&
      err.missingKeys.includes('QUICKML_PROJECT_ID')
  );

  setDocumentsEnv({ withOrg: false });
  const cfg = getConfig({ requireDocuments: true });
  assert.equal(cfg.quickml.apiBaseUrl, 'https://api.catalyst.zoho.in');
  assert.equal(cfg.quickml.endpointId, 'endpoint-123');
  assert.equal(cfg.quickml.projectId, '89157000000190001');
  assert.equal(cfg.catalyst.orgId, '');
});

test('GET /api/documents calls QuickML GET endpoint with required headers and returns documents', async () => {
  setDocumentsEnv({ withOrg: true });
  invalidateAccessToken();

  let capturedUrl = '';
  let capturedHeaders = null;
  let capturedMethod = '';

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'secret-access-token', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    capturedUrl = url;
    capturedMethod = options.method;
    capturedHeaders = options.headers;

    return new Response(
      JSON.stringify({
        allDocuments: false,
        documents: [
          { documentId: 'document-id-1', documentName: 'notes', status: 'active' },
          { documentId: 'document-id-2', documentName: 'handbook', status: 'active' },
        ],
        unavailableDocumentIds: [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const res = await GET(makeRequest());
    assert.equal(res.status, 200);
    assert.equal(
      capturedUrl,
      'https://api.catalyst.zoho.in/quickml/api/v1/genai/endpoints/endpoint-123/documents'
    );
    assert.equal(capturedMethod, 'GET');
    assert.equal(capturedHeaders.Authorization, 'Zoho-oauthtoken secret-access-token');
    assert.equal(
      capturedHeaders['X-ZIAHUB-CATALYST-PROJECT-ID'],
      '89157000000190001'
    );
    assert.equal(capturedHeaders['catalyst-org'], '60092590338');

    const rawText = await res.text();
    assert.ok(!rawText.includes('secret-access-token'));
    assert.ok(!rawText.includes('super-secret-value'));
    assert.ok(!rawText.includes('test-refresh-token'));

    const data = JSON.parse(rawText);
    assert.deepEqual(data, {
      allDocuments: false,
      documents: [
        { documentId: 'document-id-1', documentName: 'notes', status: 'active' },
        { documentId: 'document-id-2', documentName: 'handbook', status: 'active' },
      ],
      unavailableDocumentIds: [],
    });
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('GET /api/documents omits catalyst-org header when ORG_ID and CATALYST_ORG_ID are not set', async () => {
  setDocumentsEnv({ withOrg: false });
  invalidateAccessToken();

  let capturedHeaders = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'tok-no-org', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    capturedHeaders = options.headers;
    return new Response(
      JSON.stringify({
        allDocuments: true,
        documents: [],
        unavailableDocumentIds: [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const res = await GET(makeRequest());
    assert.equal(res.status, 200);
    assert.equal('catalyst-org' in capturedHeaders, false);
    const data = await res.json();
    assert.deepEqual(data, {
      allDocuments: true,
      documents: [],
      unavailableDocumentIds: [],
    });
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('parseEndpointDocumentsResponse handles empty documents and unavailableDocumentIds', () => {
  const emptyParsed = parseEndpointDocumentsResponse({
    allDocuments: false,
    documents: [],
    unavailableDocumentIds: ['missing-doc-1', 'missing-doc-2'],
  });

  assert.deepEqual(emptyParsed, {
    allDocuments: false,
    documents: [],
    unavailableDocumentIds: ['missing-doc-1', 'missing-doc-2'],
  });
});

test('GET /api/documents retries once on 401 and returns 401 with scope guidance when persistent', async () => {
  setDocumentsEnv();
  invalidateAccessToken();

  let oauthCalls = 0;
  let apiCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      oauthCalls += 1;
      return new Response(
        JSON.stringify({ access_token: `tok-${oauthCalls}`, expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    apiCalls += 1;
    return new Response(JSON.stringify({ message: 'Invalid OAuth scope' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const res = await GET(makeRequest());
    assert.equal(res.status, 401);
    assert.equal(oauthCalls, 2);
    assert.equal(apiCalls, 2);
    const body = await res.json();
    assert.equal(body.code, 'QUICKML_ERROR');
    assert.ok(body.error.includes('QuickML.endpoints.READ'));
    assert.ok(!body.error.includes('tok-1'));
    assert.ok(!body.error.includes('tok-2'));
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('GET /api/documents handles 404 invalid endpoint and 500 invalid project ID', async () => {
  setDocumentsEnv();
  invalidateAccessToken();

  let upstreamStatus = 404;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'valid-tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ message: 'Upstream failure' }), {
      status: upstreamStatus,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const res404 = await GET(makeRequest());
    assert.equal(res404.status, 404);
    const data404 = await res404.json();
    assert.ok(data404.error.includes('QUICKML_ENDPOINT_ID'));

    upstreamStatus = 500;
    const res500 = await GET(makeRequest());
    assert.equal(res500.status, 500);
    const data500 = await res500.json();
    assert.ok(data500.error.includes('X-ZIAHUB-CATALYST-PROJECT-ID'));
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('getEndpointDocuments rejects invalid payloads with 502 QuickMLError', async () => {
  setDocumentsEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'valid-tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await assert.rejects(
      () => getEndpointDocuments(),
      (err) => err instanceof QuickMLError && err.statusCode === 502
    );
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('GET /api/documents?mode=agentic_rag uses QUICKML_AGENTIC_ENDPOINT_ID', async () => {
  setDocumentsEnv();
  process.env.QUICKML_AGENTIC_ENDPOINT_URL =
    'https://api.catalyst.zoho.in/quickml/agentic';
  process.env.QUICKML_AGENTIC_ENDPOINT_KEY = 'agentic-key';
  process.env.QUICKML_AGENTIC_ENDPOINT_ID = 'agentic-endpoint-999';
  invalidateAccessToken();

  let capturedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'valid-tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    capturedUrl = url;
    return new Response(
      JSON.stringify({
        allDocuments: true,
        documents: [],
        unavailableDocumentIds: [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const res = await GET(
      new Request('http://localhost/api/documents?mode=agentic_rag', {
        method: 'GET',
      })
    );
    assert.equal(res.status, 200);
    assert.equal(
      capturedUrl,
      'https://api.catalyst.zoho.in/quickml/api/v1/genai/endpoints/agentic-endpoint-999/documents'
    );
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});
