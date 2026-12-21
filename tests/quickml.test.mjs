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
  process.env.ORG_ID = '123456789';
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

test('parseQuickMLResponse rejects invalid payloads, failure statuses, and missing/blank answers', () => {
  for (const invalid of [null, undefined, 'string', 42, []]) {
    assert.throws(
      () => parseQuickMLResponse(invalid),
      (err) => err instanceof QuickMLError && err.statusCode === 502
    );
  }

  assert.throws(
    () => parseQuickMLResponse({ status: 'failure', message: 'Index unavailable' }),
    (err) =>
      err instanceof QuickMLError &&
      err.statusCode === 502 &&
      err.message === 'Index unavailable'
  );

  assert.throws(
    () => parseQuickMLResponse({ status: 'error', error: 'Quota exceeded' }),
    (err) =>
      err instanceof QuickMLError &&
      err.statusCode === 502 &&
      err.message === 'Quota exceeded'
  );

  assert.throws(
    () => parseQuickMLResponse({ status: 'success', response: '   ' }),
    (err) => err instanceof QuickMLError && err.statusCode === 502
  );
});

test('parseQuickMLResponse handles all answer shapes, conversationId variants, and citation edge cases', () => {
  const fromNestedResponse = parseQuickMLResponse({
    response: { answer: '  Nested answer  ' },
    data: { conversation_id: 'conv-123' },
    sources: ['  Doc A  ', '', 'Doc A', { file_name: 'Doc B', url: 'null' }],
  });
  assert.equal(fromNestedResponse.answer, 'Nested answer');
  assert.equal(fromNestedResponse.conversationId, 'conv-123');
  assert.deepEqual(fromNestedResponse.citations, [
    { title: 'Doc A' },
    { title: 'Doc B', url: null },
  ]);

  const withZeroIdCitations = parseQuickMLResponse({
    output: 'Top-level output',
    conversationId: 'conv-top',
    searched_documents: [
      { document_id: 0, document_title: 'Shared Title', document_url: ' https://example.com/0 ' },
      { document_id: 1, document_title: 'Shared Title', document_url: 'https://example.com/1' },
      { document_id: 0, document_title: 'Duplicate 0' },
      { document_url: 'None' },
    ],
  });
  assert.equal(withZeroIdCitations.answer, 'Top-level output');
  assert.equal(withZeroIdCitations.conversationId, 'conv-top');
  assert.deepEqual(withZeroIdCitations.citations, [
    { title: 'Shared Title', url: 'https://example.com/0' },
    { title: 'Shared Title', url: 'https://example.com/1' },
    { title: 'Source 4', url: null },
  ]);
});

test('queryQuickML rejects non-string queries and unsupported RAG modes with 400', async () => {
  setAllValidEnv();
  for (const badQuery of [null, undefined, 123, {}, []]) {
    await assert.rejects(
      () => queryQuickML(badQuery),
      (err) => err instanceof QuickMLError && err.statusCode === 400
    );
  }

  await assert.rejects(
    () => queryQuickML('Valid question', { mode: 'unsupported_mode' }),
    (err) => err instanceof QuickMLError && err.statusCode === 400
  );
});

test('queryQuickML stops after one retry on persistent 401 and does not retry on non-401 HTTP errors', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  let oauthCalls = 0;
  let quickmlCalls = 0;
  let statusToReturn = 401;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      oauthCalls += 1;
      return new Response(
        JSON.stringify({ access_token: `tok-${oauthCalls}`, expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    quickmlCalls += 1;
    return new Response(
      JSON.stringify({ message: `Error ${statusToReturn}` }),
      { status: statusToReturn, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    // Persistent 401: retries exactly once (2 total QuickML calls), then throws 401
    await assert.rejects(
      () => queryQuickML('  trimmed query  '),
      (err) => err instanceof QuickMLError && err.statusCode === 401
    );
    assert.equal(quickmlCalls, 2);
    assert.equal(oauthCalls, 2);

    // Non-401 (e.g., 429): must NOT retry
    statusToReturn = 429;
    quickmlCalls = 0;
    await assert.rejects(
      () => queryQuickML('Rate limited?'),
      (err) =>
        err instanceof QuickMLError &&
        err.statusCode === 429 &&
        err.message === 'Error 429'
    );
    assert.equal(quickmlCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('queryQuickML handles network errors, timeouts, and non-JSON responses', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  const originalFetch = globalThis.fetch;
  let mode = 'network';

  globalThis.fetch = async (url) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'valid-tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (mode === 'network') {
      throw new Error('socket hang up');
    }
    if (mode === 'timeout') {
      const err = new Error('Timed out');
      err.name = 'TimeoutError';
      throw err;
    }
    if (mode === 'non-json-503') {
      return new Response('Service Unavailable', { status: 503 });
    }
    return new Response('Not JSON', { status: 200 });
  };

  try {
    await assert.rejects(
      () => queryQuickML('Hello'),
      (err) => err instanceof QuickMLError && err.statusCode === 502
    );

    mode = 'timeout';
    await assert.rejects(
      () => queryQuickML('Hello'),
      (err) => err instanceof QuickMLError && err.statusCode === 504
    );

    mode = 'non-json-503';
    await assert.rejects(
      () => queryQuickML('Hello'),
      (err) => err instanceof QuickMLError && err.statusCode === 503
    );

    mode = 'non-json-200';
    await assert.rejects(
      () => queryQuickML('Hello'),
      (err) => err instanceof QuickMLError && err.statusCode === 502
    );
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});

test('queryQuickML rejects oversized queries (>4000 chars) and propagates AbortSignal', async () => {
  setAllValidEnv();
  invalidateAccessToken();

  await assert.rejects(
    () => queryQuickML('a'.repeat(4001)),
    (err) => err instanceof QuickMLError && err.statusCode === 400
  );

  const controller = new AbortController();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.includes('/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'valid-tok', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
  };

  try {
    const pending = queryQuickML('Hello', { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(
      () => pending,
      (err) => err instanceof QuickMLError && err.statusCode === 499
    );
  } finally {
    globalThis.fetch = originalFetch;
    invalidateAccessToken();
  }
});
