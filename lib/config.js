/**
 * Centralized server-side configuration module.
 * Reads and validates all required environment variables without hardcoding fallbacks
 * or exposing secret values in error messages or logs.
 */

const ZOHO_ENV_VARS = [
  'ZOHO_CLIENT_ID',
  'ZOHO_CLIENT_SECRET',
  'ZOHO_REFRESH_TOKEN',
  'ZOHO_ACCOUNTS_URL',
];

const CHAT_ENV_VARS = [
  'QUICKML_ENDPOINT_URL',
  'QUICKML_ENDPOINT_KEY',
  'QUICKML_ENVIRONMENT',
  'ORG_ID',
];

const AGENTIC_ENV_VARS = [
  'QUICKML_AGENTIC_ENDPOINT_URL',
  'QUICKML_AGENTIC_ENDPOINT_KEY',
];

const DOCUMENTS_ENV_VARS = [
  'QUICKML_API_BASE_URL',
  'QUICKML_ENDPOINT_ID',
  'QUICKML_PROJECT_ID',
];

const AGENTIC_DOCUMENTS_ENV_VARS = ['QUICKML_AGENTIC_ENDPOINT_ID'];

export class ConfigurationError extends Error {
  constructor(message, missingKeys = []) {
    super(message);
    this.name = 'ConfigurationError';
    this.missingKeys = missingKeys;
  }
}

let cachedConfig = null;
let cachedRequireAgentic = false;
let cachedRequireDocuments = false;
let cachedEnvSignature = '';

function getEnvSignature(keys) {
  let sig = '';
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const val =
      key === 'ORG_ID'
        ? process.env.ORG_ID || process.env.CATALYST_ORG_ID || ''
        : process.env[key] || '';
    sig += `${key}=${val}\0`;
  }
  return sig;
}

function readTrimmedEnv(key) {
  return typeof process.env[key] === 'string' ? process.env[key].trim() : '';
}

/**
 * Validates that all required environment variables are set and non-empty.
 * Returns a structured, frozen configuration object (cached while env is unchanged).
 * Never logs or includes secret values in thrown errors.
 */
export function getConfig({
  requireAgentic = false,
  requireDocuments = false,
} = {}) {
  if (typeof window !== 'undefined') {
    throw new ConfigurationError(
      'Server configuration cannot be accessed in browser code.'
    );
  }

  const keysToValidate = [...ZOHO_ENV_VARS];
  if (!requireDocuments) {
    keysToValidate.push(...CHAT_ENV_VARS);
  }
  if (requireAgentic) {
    keysToValidate.push(...AGENTIC_ENV_VARS);
  }
  if (requireDocuments) {
    keysToValidate.push(...DOCUMENTS_ENV_VARS);
    if (requireAgentic) {
      keysToValidate.push(...AGENTIC_DOCUMENTS_ENV_VARS);
    }
  }

  const signatureKeys = [
    ...new Set([
      ...ZOHO_ENV_VARS,
      ...CHAT_ENV_VARS,
      ...AGENTIC_ENV_VARS,
      ...DOCUMENTS_ENV_VARS,
      ...AGENTIC_DOCUMENTS_ENV_VARS,
    ]),
  ];
  const envSignature = getEnvSignature(signatureKeys);
  if (
    cachedConfig &&
    envSignature === cachedEnvSignature &&
    (!requireAgentic || cachedRequireAgentic) &&
    (!requireDocuments || cachedRequireDocuments)
  ) {
    return cachedConfig;
  }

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

  const accountsUrl = readTrimmedEnv('ZOHO_ACCOUNTS_URL').replace(/\/+$/, '');
  const apiBaseUrl = readTrimmedEnv('QUICKML_API_BASE_URL').replace(/\/+$/, '');
  const orgId = (
    process.env.ORG_ID ||
    process.env.CATALYST_ORG_ID ||
    ''
  ).trim();

  cachedConfig = Object.freeze({
    zoho: Object.freeze({
      clientId: readTrimmedEnv('ZOHO_CLIENT_ID'),
      clientSecret: readTrimmedEnv('ZOHO_CLIENT_SECRET'),
      refreshToken: readTrimmedEnv('ZOHO_REFRESH_TOKEN'),
      accountsUrl,
    }),
    quickml: Object.freeze({
      endpointUrl: readTrimmedEnv('QUICKML_ENDPOINT_URL'),
      endpointKey: readTrimmedEnv('QUICKML_ENDPOINT_KEY'),
      agenticEndpointUrl: readTrimmedEnv('QUICKML_AGENTIC_ENDPOINT_URL'),
      agenticEndpointKey: readTrimmedEnv('QUICKML_AGENTIC_ENDPOINT_KEY'),
      environment: readTrimmedEnv('QUICKML_ENVIRONMENT'),
      apiBaseUrl,
      endpointId: readTrimmedEnv('QUICKML_ENDPOINT_ID'),
      agenticEndpointId: readTrimmedEnv('QUICKML_AGENTIC_ENDPOINT_ID'),
      projectId: readTrimmedEnv('QUICKML_PROJECT_ID'),
    }),
    catalyst: Object.freeze({
      orgId,
    }),
  });
  cachedRequireAgentic = requireAgentic;
  cachedRequireDocuments = requireDocuments;
  cachedEnvSignature = envSignature;

  return cachedConfig;
}
