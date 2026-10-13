import test from 'node:test';
import assert from 'node:assert';
import { loadConfig, validateConfig, getSafeConfigSummary } from '../../src/config/index.js';
import { ConfigurationError } from '../../src/core/errors.js';

test('loadConfig returns valid default configuration', () => {
  const config = loadConfig({ env: 'test', inMemory: true });
  assert.strictEqual(config.env, 'test');
  assert.strictEqual(config.retry.maxAttempts, 4);
  assert.strictEqual(config.wordpress.mockMode, true);
  assert.strictEqual(config.aiProvider.mockMode, true);
});

test('validateConfig rejects non-4 maxAttempts', () => {
  const config = loadConfig();
  config.retry.maxAttempts = 5;
  assert.throws(() => validateConfig(config), ConfigurationError);
});

test('validateConfig rejects live WP without credentials', () => {
  const config = loadConfig({
    wordpress: {
      enabled: true,
      mockMode: false,
      apiUrl: '',
    },
  });
  assert.throws(() => validateConfig(config), ConfigurationError);
});

test('getSafeConfigSummary redacts secret values', () => {
  const config = loadConfig({
    wordpress: {
      applicationPassword: 'super_secret_password',
      username: 'admin',
    },
    aiProvider: {
      apiKey: 'sk-1234567890abcdef',
    },
  });
  const summary = getSafeConfigSummary(config);
  assert.strictEqual(summary.wordpress.applicationPassword, '[REDACTED]');
  assert.strictEqual(summary.aiProvider.apiKey, '[REDACTED]');
  assert.strictEqual(summary.wordpress.username, 'admin');
});
