/**
 * Server-side Zoho OAuth 2.0 token manager.
 * Generates access tokens via refresh_token grant, caches them in memory,
 * deduplicates concurrent refresh requests, and refreshes before expiry.
 */

import { getConfig } from './config.js';

const EXPIRY_BUFFER_MS = 60 * 1000; // Refresh 60s before actual expiration
const DEFAULT_EXPIRES_IN_SEC = 3600;

let tokenCache = {
  accessToken: null,
  expiresAt: 0,
};

let inFlightRefresh = null;

export class ZohoAuthError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'ZohoAuthError';
    this.statusCode = statusCode;
  }
}

/**
 * Clears the cached access token (e.g., when QuickML returns 401).
 */
export function invalidateAccessToken() {
  tokenCache = {
    accessToken: null,
    expiresAt: 0,
  };
}

/**
 * Returns true if the cached token is present and not within the expiry buffer.
 */
function hasValidCachedToken() {
  return (
    typeof tokenCache.accessToken === 'string' &&
    tokenCache.accessToken.length > 0 &&
    Date.now() < tokenCache.expiresAt - EXPIRY_BUFFER_MS
  );
}

/**
 * Requests a fresh access token from Zoho Accounts OAuth 2.0 endpoint.
 */
async function refreshAccessToken() {
  const { zoho } = getConfig();
  const tokenUrl = `${zoho.accountsUrl}/oauth/v2/token`;

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: zoho.clientId,
    client_secret: zoho.clientSecret,
    refresh_token: zoho.refreshToken,
  });

  let response;
  try {
    response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    const reason =
      err?.name === 'TimeoutError'
        ? 'Request timed out'
        : err?.message || 'Network error';
    throw new ZohoAuthError(
      `Unable to reach Zoho OAuth server: ${reason}`,
      err?.name === 'TimeoutError' ? 504 : 502
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new ZohoAuthError(
      `Invalid JSON response from Zoho OAuth server (HTTP ${response.status}).`,
      502
    );
  }

  if (!response.ok || data.error || !data.access_token) {
    const errorCode = data?.error || `HTTP_${response.status}`;
    throw new ZohoAuthError(
      `Zoho OAuth token refresh failed (${errorCode}). Verify ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN, and ZOHO_ACCOUNTS_URL.`,
      401
    );
  }

  const expiresInSec =
    typeof data.expires_in === 'number' && data.expires_in > 0
      ? data.expires_in
      : DEFAULT_EXPIRES_IN_SEC;

  tokenCache = {
    accessToken: data.access_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };

  return tokenCache.accessToken;
}

/**
 * Returns a valid Zoho OAuth access token, using the in-memory cache when valid
 * or refreshing automatically when missing/expired.
 */
export async function getAccessToken({ forceRefresh = false } = {}) {
  if (forceRefresh) {
    invalidateAccessToken();
  }

  if (hasValidCachedToken()) {
    return tokenCache.accessToken;
  }

  if (!inFlightRefresh) {
    inFlightRefresh = refreshAccessToken().finally(() => {
      inFlightRefresh = null;
    });
  }

  return inFlightRefresh;
}
