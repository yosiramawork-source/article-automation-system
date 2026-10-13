import test from 'node:test';
import assert from 'node:assert';
import { redactSecrets } from '../../src/core/utils.js';
import { createDatabase } from '../../src/storage/database.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { CostRepository } from '../../src/storage/repositories/costRepo.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { GateRepository } from '../../src/storage/repositories/gateRepo.js';
import { PublicationRepository } from '../../src/storage/repositories/publicationRepo.js';
import { AuditReporting } from '../../src/modules/auditReporting/index.js';
import { VALUE_KIND } from '../../src/core/constants.js';

test('redactSecrets: Strips API keys, passwords, and tokens from nested structures', () => {
  const input = {
    apiKey: 'sk-prod-999999999',
    wordpress: {
      username: 'editor',
      applicationPassword: 'wp_app_pass_secret_value',
      headers: {
        authorization: 'Bearer token_secret_12345678',
      },
    },
    items: [
      { secretField: 'top_secret', publicField: 'visible' },
      'Bearer token_abc12345678 in plain string',
    ],
  };

  const clean = redactSecrets(input);

  assert.strictEqual(clean.apiKey, '[REDACTED]');
  assert.strictEqual(clean.wordpress.applicationPassword, '[REDACTED]');
  assert.strictEqual(clean.wordpress.headers.authorization, '[REDACTED]');
  assert.strictEqual(clean.items[0].publicField, 'visible');
  assert.ok(!clean.items[1].includes('token_abc12345678'));
});

test('AuditReporting & RULE-041: Quota check detects daily limit and preserves cost distinctions', () => {
  const db = createDatabase({ inMemory: true });
  const eventRepo = new EventRepository(db);
  const costRepo = new CostRepository(db);
  const jobRepo = new JobRepository(db);
  const articleRepo = new ArticleRepository(db);
  const gateRepo = new GateRepository(db);
  const publicationRepo = new PublicationRepository(db);

  const reporting = new AuditReporting({
    eventRepo,
    costRepo,
    jobRepo,
    articleRepo,
    gateRepo,
    publicationRepo,
  });

  // Record an actual cost
  reporting.recordUsage({
    providerRef: 'ai_mock',
    operationType: 'generation',
    costAmount: 0.50,
    valueKind: VALUE_KIND.ACTUAL,
  });

  // Record an estimated cost
  reporting.recordUsage({
    providerRef: 'ai_mock',
    operationType: 'research',
    costAmount: 0.60,
    valueKind: VALUE_KIND.ESTIMATED,
  });

  // Check quota limit with maxDailyCost = 1.00 (total is 1.10)
  const quota = reporting.checkQuotaLimits({ maxDailyCost: 1.00 });
  assert.strictEqual(quota.quotaExceeded, true);
  assert.ok(quota.reason.includes('Daily cost limit reached'));

  const report = reporting.getOperationalReport();
  assert.ok(report.costSummary.length >= 2);
});
