import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigurationError } from '../lib/config.js';
import { invalidateAccessToken } from '../lib/zohoAuth.js';
import {
  queryQuickML,
  parseQuickMLResponse,
  QuickMLError,
  RAG_MODES,
} from '../lib/quickml.js';

function setAllValidEnv() {
  process.env.ZOHO_CLIENT_ID = 'test-client-id';
  process.env.ZOHO_CLIENT_SECRET = 'super-secret-value';
  process.env.ZOHO_REFRESH_TOKEN = 'test-refresh-token';
  process.env.ZOHO_ACCOUNTS_URL = 'https://accounts.zoho.in';
  process.env.QUICKML_ENDPOINT_URL = 'https://api.catalyst.zoho.in/quickml/rag';
  process.env.QUICKML_ENDPOINT_KEY = 'test-endpoint-key';
  process.env.QUICKML_ENVIRONMENT = 'Development';
  process.env.CATALYST_ORG_ID = '123456789';
}

test('parseQuickMLResponse extracts answer and citations from nested QuickML payloads', () => {
  const parsed = parseQuickMLResponse({
    status: 'success',
    response_type: 'rag',
    data: {
      output: 'You can reset your password from Settings > Security.',
      citations: [
        { title: 'Account Guide.pdf', url: 'https://docs.example.com/account' },
      ],
    },
  });

  assert.equal(
    parsed.answer,
    'You can reset your password from Settings > Security.'
  );
  assert.equal(parsed.responseType, 'rag');
  assert.equal(parsed.citations.length, 1);
  assert.equal(parsed.citations[0].title, 'Account Guide.pdf');
});

test('parseQuickMLResponse extracts and deduplicates QuickML searched_documents', () => {
  const parsed = parseQuickMLResponse({
    status: 'success',
    response: 'Upload files via desktop, WorkDrive, or Zoho Learn.',
    searched_documents: [
      {
        document_id: '101',
        document_title: 'QuickML KB Guide',
        document_url: 'None',
        content: 'Chunk 1',
      },
      {
        document_id: '101',
        document_title: 'QuickML KB Guide',
        document_url: 'None',
        content: 'Chunk 2',
      },
    ],
  });

  assert.equal(parsed.citations.length, 1);
  assert.equal(parsed.citations[0].title, 'QuickML KB Guide');
  assert.equal(parsed.citations[0].url, null);
});

test('queryQuickML rejects empty query with 400 QuickMLError', async () => {
  setAllValidEnv();
  await assert.rejects(
    () => queryQuickML('   '),
    (err) => err instanceof QuickMLError && err.statusCode === 400
  );
});

test('queryQuickML sends required headers and retries once on 401', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  let oauthCalls = 0;
  let quickmlCalls = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options) => {
    if (url.includes('/oauth/v2/token')) {
      oauthCalls += 1;
      return new Response(
        JSON.stringify({ access_token: `token-${oauthCalls}`, expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    quickmlCalls += 1;
    assert.equal(options.headers['x-quickml-endpoint-key'], 'test-endpoint-key');
    assert.equal(options.headers['CATALYST-ORG'], '123456789');
    assert.equal(options.headers.Environment, 'Development');
    assert.equal(options.body, JSON.stringify({ query: 'How does billing work?' }));

    if (quickmlCalls === 1) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    assert.equal(options.headers.Authorization, 'Zoho-oauthtoken token-2');
    return new Response(
      JSON.stringify({
        status: 'success',
        response: 'Billing is monthly per active seat.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const res = await queryQuickML('How does billing work?');
    assert.equal(oauthCalls, 2);
    assert.equal(quickmlCalls, 2);
    assert.equal(res.answer, 'Billing is monthly per active seat.');
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('queryQuickML routes agentic_rag mode to agentic deployment and returns conversationId', async () => {
  setAllValidEnv();
  delete process.env.QUICKML_AGENTIC_ENDPOINT_URL;
  delete process.env.QUICKML_AGENTIC_ENDPOINT_KEY;

  await assert.rejects(
    () => queryQuickML('Follow up?', { mode: RAG_MODES.AGENTIC_RAG }),
    (err) => err instanceof ConfigurationError
  );

  process.env.QUICKML_AGENTIC_ENDPOINT_URL =
    'https://api.catalyst.zoho.in/quickml/agentic';
  process.env.QUICKML_AGENTIC_ENDPOINT_KEY = 'agentic-key';
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'agentic-token', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    assert.equal(url, 'https://api.catalyst.zoho.in/quickml/agentic');
    assert.equal(options.headers['x-quickml-endpoint-key'], 'agentic-key');
    assert.equal(
      options.body,
      JSON.stringify({ query: 'Follow up?' })
    );

    return new Response(
      JSON.stringify({
        status: 'success',
        response: 'Agentic answer.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const res = await queryQuickML('Follow up?', { mode: RAG_MODES.AGENTIC_RAG });
    assert.equal(res.answer, 'Agentic answer.');
    assert.equal(res.mode, RAG_MODES.AGENTIC_RAG);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});
