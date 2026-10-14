/**
 * Configuration Manager & Validator
 * Enforces safe environment boundaries, secret handling, and quota limits
 */

import { ConfigurationError } from '../core/errors.js';
import { redactSecrets } from '../core/utils.js';

export function loadConfig(overrides = {}) {
  const env = process.env.NODE_ENV || overrides.env || 'local';

  const config = {
    env,
    isLocal: env === 'local' || env === 'test',
    isTest: env === 'test',
    isProduction: env === 'production',

    storage: {
      dbPath: overrides.storage?.dbPath || overrides.dbPath || process.env.DB_PATH || 'data/article_automation.db',
      inMemory: Boolean(overrides.storage?.inMemory ?? overrides.inMemory),
    },

    discovery: {
      mockMode: overrides.discovery?.mockMode ?? (process.env.DISCOVERY_MOCK_MODE !== 'false'),
      timeoutMs: Number(overrides.discovery?.timeoutMs || process.env.DISCOVERY_TIMEOUT_MS || 10000),
    },

    research: {
      mockMode: overrides.research?.mockMode ?? (process.env.RESEARCH_MOCK_MODE !== 'false'),
      timeoutMs: Number(overrides.research?.timeoutMs || process.env.RESEARCH_TIMEOUT_MS || 10000),
      maxResponseBytes: Number(overrides.research?.maxResponseBytes || process.env.RESEARCH_MAX_BYTES || 2 * 1024 * 1024),
      seedUrls: overrides.research?.seedUrls || (process.env.RESEARCH_SEED_URLS ? process.env.RESEARCH_SEED_URLS.split(',').map((s) => s.trim()).filter(Boolean) : []),
    },

    wordpress: {
      enabled: overrides.wordpress?.enabled ?? (process.env.WP_ENABLED === 'true'),
      targetSiteRef: overrides.wordpress?.targetSiteRef || process.env.WP_TARGET_SITE_REF || 'wordpress_test_site',
      apiUrl: overrides.wordpress?.apiUrl || process.env.WP_API_URL || '',
      username: overrides.wordpress?.username || process.env.WP_USERNAME || '',
      applicationPassword: overrides.wordpress?.applicationPassword || process.env.WP_APP_PASSWORD || '',
      timeoutMs: Number(overrides.wordpress?.timeoutMs || process.env.WP_TIMEOUT_MS || 10000),
      mockMode: overrides.wordpress?.mockMode ?? (process.env.WP_MOCK_MODE !== 'false'),
      defaultStatus: overrides.wordpress?.defaultStatus || process.env.WP_DEFAULT_STATUS || 'draft',
    },

    aiProvider: {
      enabled: overrides.aiProvider?.enabled ?? (process.env.AI_ENABLED === 'true'),
      providerRef: overrides.aiProvider?.providerRef || process.env.AI_PROVIDER_REF || 'mock_provider',
      apiKey: overrides.aiProvider?.apiKey || process.env.AI_API_KEY || '',
      model: overrides.aiProvider?.model || process.env.AI_MODEL || 'mock-gpt-v1',
      baseUrl: (overrides.aiProvider?.baseUrl || process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      timeoutMs: Number(overrides.aiProvider?.timeoutMs || process.env.AI_TIMEOUT_MS || 15000),
      mockMode: overrides.aiProvider?.mockMode ?? (process.env.AI_MOCK_MODE !== 'false'),
    },

    quotaLimits: {
      maxDailyCost: overrides.quotaLimits?.maxDailyCost ?? (process.env.MAX_DAILY_COST ? Number(process.env.MAX_DAILY_COST) : null),
      maxMonthlyCost: overrides.quotaLimits?.maxMonthlyCost ?? (process.env.MAX_MONTHLY_COST ? Number(process.env.MAX_MONTHLY_COST) : null),
      stopOnQuotaExceeded: overrides.quotaLimits?.stopOnQuotaExceeded ?? (process.env.STOP_ON_QUOTA === 'true'),
      rateLimitRpm: overrides.quotaLimits?.rateLimitRpm ? Number(overrides.quotaLimits.rateLimitRpm) : null,
    },

    retry: {
      maxAttempts: 4, // Strict rule: 1 initial + 3 retries = 4 total
      retryDelayMs: Number(overrides.retry?.retryDelayMs || process.env.RETRY_DELAY_MS || 0),
    },
  };

  return config;
}

export function validateConfig(config) {
  const issues = [];

  if (!config.env) {
    issues.push('Missing environment configuration');
  }

  if (config.retry.maxAttempts !== 4) {
    issues.push('maxAttempts must be strictly 4 according to RULE-029 and INV-010');
  }

  if (config.wordpress.defaultStatus && !['draft', 'publish', 'future'].includes(config.wordpress.defaultStatus)) {
    issues.push(`Invalid wordpress defaultStatus "${config.wordpress.defaultStatus}": must be draft, publish, or future`);
  }

  // If WordPress is not in mock mode, require valid endpoint and auth
  if (config.wordpress.enabled && !config.wordpress.mockMode) {
    if (!config.wordpress.apiUrl) issues.push('WordPress apiUrl is required for live integration');
    if (!config.wordpress.username) issues.push('WordPress username is required for live integration');
    if (!config.wordpress.applicationPassword) issues.push('WordPress application password is required for live integration');
  }

  // If AI Provider is not in mock mode, require valid key
  if (config.aiProvider.enabled && !config.aiProvider.mockMode) {
    if (!config.aiProvider.apiKey) issues.push('AI Provider apiKey is required for live integration');
  }

  if (issues.length > 0) {
    throw new ConfigurationError(`Configuration validation failed: ${issues.join('; ')}`, { issues });
  }

  return true;
}

export function getSafeConfigSummary(config) {
  return redactSecrets(config);
}
