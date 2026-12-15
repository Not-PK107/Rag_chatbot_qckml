/**
 * Centralized server-side configuration module.
 * Reads and validates all required environment variables without hardcoding fallbacks
 * or exposing secret values in error messages or logs.
 */

const REQUIRED_ENV_VARS = [
  'ZOHO_CLIENT_ID',
  'ZOHO_CLIENT_SECRET',
  'ZOHO_REFRESH_TOKEN',
  'ZOHO_ACCOUNTS_URL',
  'QUICKML_ENDPOINT_URL',
  'QUICKML_ENDPOINT_KEY',
  'QUICKML_ENVIRONMENT',
  'ORG_ID',
];

const AGENTIC_ENV_VARS = [
  'QUICKML_AGENTIC_ENDPOINT_URL',
  'QUICKML_AGENTIC_ENDPOINT_KEY',
];

export class ConfigurationError extends Error {
  constructor(message, missingKeys = []) {
    super(message);
    this.name = 'ConfigurationError';
    this.missingKeys = missingKeys;
  }
}

/**
 * Validates that all required environment variables are set and non-empty.
 * Returns a structured, frozen configuration object.
 * Never logs or includes secret values in thrown errors.
 */
export function getConfig({ requireAgentic = false } = {}) {
  if (typeof window !== 'undefined') {
    throw new ConfigurationError(
      'Server configuration cannot be accessed in browser code.'
    );
  }

  const keysToValidate = requireAgentic
    ? [...REQUIRED_ENV_VARS, ...AGENTIC_ENV_VARS]
    : REQUIRED_ENV_VARS;

  const missingKeys = keysToValidate.filter((key) => {
    const value =
      key === 'ORG_ID'
        ? process.env.ORG_ID || process.env.CATALYST_ORG_ID
        : process.env[key];
    return typeof value !== 'string' || value.trim() === '';
  });

  if (missingKeys.length > 0) {
    throw new ConfigurationError(
      `Missing required environment variable(s): ${missingKeys.join(', ')}. Check your .env.local or deployment environment configuration.`,
      missingKeys
    );
  }

  const accountsUrl = process.env.ZOHO_ACCOUNTS_URL.trim().replace(/\/+$/, '');
  const agenticEndpointUrl =
    typeof process.env.QUICKML_AGENTIC_ENDPOINT_URL === 'string'
      ? process.env.QUICKML_AGENTIC_ENDPOINT_URL.trim()
      : '';
  const agenticEndpointKey =
    typeof process.env.QUICKML_AGENTIC_ENDPOINT_KEY === 'string'
      ? process.env.QUICKML_AGENTIC_ENDPOINT_KEY.trim()
      : '';

  return Object.freeze({
    zoho: Object.freeze({
      clientId: process.env.ZOHO_CLIENT_ID.trim(),
      clientSecret: process.env.ZOHO_CLIENT_SECRET.trim(),
      refreshToken: process.env.ZOHO_REFRESH_TOKEN.trim(),
      accountsUrl,
    }),
    quickml: Object.freeze({
      endpointUrl: process.env.QUICKML_ENDPOINT_URL.trim(),
      endpointKey: process.env.QUICKML_ENDPOINT_KEY.trim(),
      agenticEndpointUrl,
      agenticEndpointKey,
      environment: process.env.QUICKML_ENVIRONMENT.trim(),
    }),
    catalyst: Object.freeze({
      orgId: (process.env.ORG_ID || process.env.CATALYST_ORG_ID).trim(),
    }),
  });
}
