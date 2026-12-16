/**
 * Server-side Zoho Catalyst QuickML RAG client.
 * Supports both Response Generation and Agentic RAG deployments,
 * with automatic 401 token refresh retry and defensive payload parsing.
 */

import { getConfig } from './config.js';
import { getAccessToken } from './zohoAuth.js';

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

      const dedupeKey = entry.document_id || title;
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
async function executeQuickMLRequest(target, accessToken) {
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
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError';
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
  { mode = RAG_MODES.RESPONSE_GENERATION } = {}
) {
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw new QuickMLError('Query must be a non-empty string.', 400);
  }

  const validModes = Object.values(RAG_MODES);
  if (!validModes.includes(mode)) {
    throw new QuickMLError(`Unsupported RAG mode: ${mode}`, 400);
  }

  const trimmedQuery = query.trim();
  const target = resolveTargetDeployment(mode, trimmedQuery);

  let accessToken = await getAccessToken();
  let response = await executeQuickMLRequest(target, accessToken);

  if (response.status === 401) {
    accessToken = await getAccessToken({ forceRefresh: true });
    response = await executeQuickMLRequest(target, accessToken);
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
