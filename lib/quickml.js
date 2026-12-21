/**
 * Server-side Zoho Catalyst QuickML RAG client.
 * Supports both Response Generation and Agentic RAG deployments,
 * with automatic 401 token refresh retry and defensive payload parsing.
 */

import { getConfig } from './config.js';
import { getAccessToken } from './zohoAuth.js';

export const MAX_QUERY_LENGTH = 4000;

export const RAG_MODES = Object.freeze({
  RESPONSE_GENERATION: 'response_generation',
  AGENTIC_RAG: 'agentic_rag',
});

export class QuickMLError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'QuickMLError';
    this.statusCode = statusCode;
  }
}

/**
 * Extracts normalized citation/source objects if QuickML returns them.
 */
function extractCitations(payload) {
  const candidates = [
    payload?.searched_documents,
    payload?.citations,
    payload?.sources,
    payload?.references,
    payload?.documents,
    payload?.data?.searched_documents,
    payload?.data?.citations,
    payload?.data?.sources,
    payload?.data?.references,
    payload?.response?.citations,
    payload?.response?.sources,
    payload?.response?.references,
  ];

  const rawList = candidates.find((item) => Array.isArray(item));
  if (!rawList) return [];

  const seen = new Set();
  const citations = [];

  for (let idx = 0; idx < rawList.length; idx += 1) {
    const entry = rawList[idx];
    if (typeof entry === 'string') {
      const title = entry.trim();
      if (title && !seen.has(title)) {
        seen.add(title);
        citations.push({ title });
      }
      continue;
    }

    if (entry && typeof entry === 'object') {
      const title =
        entry.document_title ||
        entry.title ||
        entry.document_name ||
        entry.doc_name ||
        entry.file_name ||
        entry.source ||
        entry.name ||
        `Source ${idx + 1}`;

      const rawUrl = entry.document_url || entry.url || entry.link;
      const url =
        typeof rawUrl === 'string' &&
        rawUrl.trim() !== '' &&
        rawUrl.trim().toLowerCase() !== 'none' &&
        rawUrl.trim().toLowerCase() !== 'null'
          ? rawUrl.trim()
          : null;

      const dedupeKey =
        entry.document_id !== undefined &&
        entry.document_id !== null &&
        entry.document_id !== ''
          ? entry.document_id
          : title;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        citations.push({ title, url });
      }
    }
  }

  return citations;
}

/**
 * Extracts the generated answer text and optional Agentic conversation ID
 * from QuickML RAG JSON structures.
 */
export function parseQuickMLResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new QuickMLError('Empty or invalid response from QuickML endpoint.', 502);
  }

  if (payload.status === 'failure' || payload.status === 'error') {
    const detail =
      payload.message || payload.error || 'QuickML returned a failure status.';
    throw new QuickMLError(detail, 502);
  }

  const textCandidates = [
    typeof payload.response === 'string' ? payload.response : null,
    payload.response?.output,
    payload.response?.content,
    payload.response?.answer,
    payload.response?.text,
    typeof payload.data === 'string' ? payload.data : null,
    typeof payload.data?.response === 'string' ? payload.data.response : null,
    payload.data?.output,
    payload.data?.content,
    payload.data?.answer,
    payload.data?.text,
    payload.output,
    payload.content,
    payload.answer,
    payload.text,
  ];

  const answer = textCandidates.find(
    (val) => typeof val === 'string' && val.trim().length > 0
  );

  if (!answer) {
    throw new QuickMLError(
      'QuickML response did not contain a readable answer field.',
      502
    );
  }

  const conversationId =
    payload.conversation_id ||
    payload.conversationId ||
    payload.data?.conversation_id ||
    payload.data?.conversationId ||
    null;

  return {
    answer: answer.trim(),
    responseType:
      payload.response_type || payload.data?.response_type || 'text',
    citations: extractCitations(payload),
    conversationId,
  };
}

/**
 * Resolves the endpoint URL, key, and request body for the selected RAG mode.
 */
function resolveTargetDeployment(mode, query) {
  const isAgentic = mode === RAG_MODES.AGENTIC_RAG;
  const cfg = getConfig({ requireAgentic: isAgentic });

  return {
    endpointUrl: isAgentic
      ? cfg.quickml.agenticEndpointUrl
      : cfg.quickml.endpointUrl,
    endpointKey: isAgentic
      ? cfg.quickml.agenticEndpointKey
      : cfg.quickml.endpointKey,
    environment: cfg.quickml.environment,
    orgId: cfg.catalyst.orgId,
    requestBody: { query },
  };
}

/**
 * Sends a single user query to the resolved QuickML RAG endpoint.
 */
async function executeQuickMLRequest(target, accessToken, signal) {
  const timeoutSignal = AbortSignal.timeout(60_000);
  const requestSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  let response;
  try {
    response = await fetch(target.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Zoho-oauthtoken ${accessToken}`,
        Environment: target.environment,
        'x-quickml-endpoint-key': target.endpointKey,
        'CATALYST-ORG': target.orgId,
      },
      body: JSON.stringify(target.requestBody),
      cache: 'no-store',
      signal: requestSignal,
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError';
    const isAborted = err?.name === 'AbortError' || signal?.aborted;
    if (isAborted && !isTimeout) {
      throw new QuickMLError('Request was cancelled.', 499);
    }
    throw new QuickMLError(
      isTimeout
        ? 'QuickML endpoint timed out. Please try again.'
        : `Unable to reach QuickML endpoint: ${err.message}`,
      isTimeout ? 504 : 502
    );
  }

  return response;
}

/**
 * Queries the selected QuickML RAG deployment with automatic OAuth token acquisition
 * and one-time retry on HTTP 401 (expired/revoked access token).
 */
export async function queryQuickML(
  query,
  { mode = RAG_MODES.RESPONSE_GENERATION, signal } = {}
) {
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new QuickMLError('Query must be a non-empty string.', 400);
  }

  const trimmedQuery = query.trim();
  if (trimmedQuery.length > MAX_QUERY_LENGTH) {
    throw new QuickMLError(
      `Query must be ${MAX_QUERY_LENGTH} characters or fewer.`,
      400
    );
  }

  const validModes = Object.values(RAG_MODES);
  if (!validModes.includes(mode)) {
    throw new QuickMLError(`Unsupported RAG mode: ${mode}`, 400);
  }

  const target = resolveTargetDeployment(mode, trimmedQuery);

  let accessToken = await getAccessToken();
  let response = await executeQuickMLRequest(target, accessToken, signal);

  if (response.status === 401) {
    accessToken = await getAccessToken({ forceRefresh: true });
    response = await executeQuickMLRequest(target, accessToken, signal);
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new QuickMLError(
      `QuickML endpoint returned non-JSON response (HTTP ${response.status}).`,
      response.status >= 400 ? response.status : 502
    );
  }

  if (!response.ok) {
    const errDetail =
      payload?.message ||
      payload?.error ||
      `QuickML request failed with HTTP ${response.status}.`;
    throw new QuickMLError(errDetail, response.status);
  }

  return {
    ...parseQuickMLResponse(payload),
    mode,
  };
}

/**
 * Parses and normalizes the QuickML Endpoint Documents GET response.
 */
export function parseEndpointDocumentsResponse(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new QuickMLError(
      'Empty or invalid response from QuickML documents endpoint.',
      502
    );
  }

  if (payload.status === 'failure' || payload.status === 'error') {
    const detail =
      payload.message || payload.error || 'QuickML returned a failure status.';
    throw new QuickMLError(detail, 502);
  }

  const allDocuments = payload.allDocuments === true;

  const rawDocuments = Array.isArray(payload.documents)
    ? payload.documents
    : [];
  const documents = [];
  for (let i = 0; i < rawDocuments.length; i += 1) {
    const doc = rawDocuments[i];
    if (!doc || typeof doc !== 'object') continue;
    const documentId =
      doc.documentId !== undefined && doc.documentId !== null
        ? String(doc.documentId).trim()
        : '';
    const documentName =
      typeof doc.documentName === 'string' && doc.documentName.trim()
        ? doc.documentName.trim()
        : documentId || `Document ${i + 1}`;
    const status =
      typeof doc.status === 'string' && doc.status.trim()
        ? doc.status.trim()
        : 'unknown';

    documents.push({ documentId, documentName, status });
  }

  const rawUnavailable = Array.isArray(payload.unavailableDocumentIds)
    ? payload.unavailableDocumentIds
    : [];
  const unavailableDocumentIds = rawUnavailable
    .map((id) => (id !== undefined && id !== null ? String(id).trim() : ''))
    .filter(Boolean);

  return {
    allDocuments,
    documents,
    unavailableDocumentIds,
  };
}

function mapDocumentsHttpError(status, payload) {
  const upstreamDetail =
    payload?.message || payload?.error || payload?.detail || '';

  if (status === 401) {
    return (
      'QuickML authentication failed (HTTP 401). The OAuth token may be invalid/expired or missing the QuickML.endpoints.READ scope.' +
      (upstreamDetail ? ` (${upstreamDetail})` : '')
    );
  }
  if (status === 404) {
    return (
      'QuickML endpoint not found (HTTP 404). Verify QUICKML_ENDPOINT_ID exists and belongs to QUICKML_PROJECT_ID.' +
      (upstreamDetail ? ` (${upstreamDetail})` : '')
    );
  }
  if (status === 500) {
    return (
      'QuickML returned a server error (HTTP 500). Verify X-ZIAHUB-CATALYST-PROJECT-ID (QUICKML_PROJECT_ID) is valid.' +
      (upstreamDetail ? ` (${upstreamDetail})` : '')
    );
  }
  return (
    upstreamDetail || `QuickML documents request failed with HTTP ${status}.`
  );
}

async function executeEndpointDocumentsRequest(
  cfg,
  endpointId,
  accessToken,
  signal
) {
  const timeoutSignal = AbortSignal.timeout(30_000);
  const requestSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  const url = `${cfg.quickml.apiBaseUrl}/quickml/api/v1/genai/endpoints/${encodeURIComponent(endpointId)}/documents`;
  const headers = {
    Authorization: `Zoho-oauthtoken ${accessToken}`,
    'X-ZIAHUB-CATALYST-PROJECT-ID': cfg.quickml.projectId,
  };
  if (cfg.catalyst.orgId) {
    headers['catalyst-org'] = cfg.catalyst.orgId;
  }

  try {
    return await fetch(url, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: requestSignal,
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError';
    const isAborted = err?.name === 'AbortError' || signal?.aborted;
    if (isAborted && !isTimeout) {
      throw new QuickMLError('Request was cancelled.', 499);
    }
    throw new QuickMLError(
      isTimeout
        ? 'QuickML documents endpoint timed out. Please try again.'
        : `Unable to reach QuickML documents endpoint: ${err.message}`,
      isTimeout ? 504 : 502
    );
  }
}

/**
 * Fetches documents associated with the configured QuickML RAG endpoint.
 * Automatically acquires/refreshes the Zoho OAuth token and retries once on 401.
 */
export async function getEndpointDocuments({
  mode = RAG_MODES.RESPONSE_GENERATION,
  signal,
} = {}) {
  const validModes = Object.values(RAG_MODES);
  if (!validModes.includes(mode)) {
    throw new QuickMLError(`Unsupported RAG mode: ${mode}`, 400);
  }

  const isAgentic = mode === RAG_MODES.AGENTIC_RAG;
  const cfg = getConfig({ requireDocuments: true, requireAgentic: isAgentic });
  const endpointId = isAgentic
    ? cfg.quickml.agenticEndpointId
    : cfg.quickml.endpointId;

  let accessToken = await getAccessToken();
  let response = await executeEndpointDocumentsRequest(
    cfg,
    endpointId,
    accessToken,
    signal
  );

  if (response.status === 401) {
    accessToken = await getAccessToken({ forceRefresh: true });
    response = await executeEndpointDocumentsRequest(
      cfg,
      endpointId,
      accessToken,
      signal
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new QuickMLError(
      `QuickML documents endpoint returned non-JSON response (HTTP ${response.status}).`,
      response.status >= 400 ? response.status : 502
    );
  }

  if (!response.ok) {
    throw new QuickMLError(
      mapDocumentsHttpError(response.status, payload),
      response.status
    );
  }

  return parseEndpointDocumentsResponse(payload);
}
