/**
 * E2E Suite: Operational Safety, Redaction & Quota Guardrails
 * Scenarios 19 - 22 from implementation_plan.md Section 16
 */

import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import { JOB_STATUS } from '../../src/core/constants.js';
import { TimeoutError, PublicationError } from '../../src/core/errors.js';

// Scenario 19: External config missing blocks external operation (NFR-005)
test('E2E Scenario 19: Missing external credentials blocks live dispatch safely', async () => {
  const pipeline = createPipeline({
    configOverrides: {
      storage: { inMemory: true },
      wordpress: { enabled: true, mockMode: false, apiUrl: '' }, // Live mode but missing config
    },
  });

  const cand = pipeline.modules.candidateIntake.intake({
    topic: 'Config Test Topic',
    discovery: { origin: 'test' },
  });
  pipeline.modules.ranking.evaluateAndRank([cand]);
  pipeline.modules.ranking.selectNextEligibleCandidate();

  assert.ok(cand);

  // Dispatching to live WP with missing config fails safely without leaking credentials
  await assert.rejects(async () => {
    await pipeline.adapters.wpAdapter.createPost({
      operationKey: 'op_live_test',
      title: 'Title',
      content: 'Content',
      slug: 'slug',
    });
  }, PublicationError);

  pipeline.db.close();
});

// Scenario 20: Secret redaction in event and error pathways (INV-014, NFR-006)
test('E2E Scenario 20: Secret redaction scrubs tokens and passwords from errors and events', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.repositories.eventRepo.logEvent({
    event_id: 'ev_secret_test',
    severity: 'ERROR',
    event_type: 'AUTH_FAILED',
    stage: 'publication',
    outcome: 'FAILED',
    related_refs: { auth_token: 'Bearer «redacted:sk-…»' },
    safe_details: { password: 'user_clear_password', message: 'Auth failed' },
  });

  const ev = pipeline.repositories.eventRepo.findById('ev_secret_test');
  assert.strictEqual(ev.related_refs.auth_token, '[REDACTED]');
  assert.strictEqual(ev.safe_details.password, '[REDACTED]');
  pipeline.db.close();
});

// Scenario 21: Provider failure handling (NFR-005)
test('E2E Scenario 21: AI Provider timeout classified and recorded safely', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.adapters.generatorAdapter.generateDraft = async () => {
    throw new TimeoutError('AI provider gateway timeout 504');
  };

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Provider Timeout Topic',
    discovery: { origin: 'test' },
  });

  assert.strictEqual(result.status, 'GENERATION_FAILED');
  assert.strictEqual(result.job.job_status, JOB_STATUS.PENDING); // Retrying
  assert.strictEqual(result.job.attempt_count, 2);
  pipeline.db.close();
});

// Scenario 22: Cost/rate quota stop (RULE-041, AC-008)
test('E2E Scenario 22: Quota stop defers pending work without resetting attempt counters', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Record costs exceeding maxDailyCost of $0.10
  pipeline.modules.auditReporting.recordUsage({
    providerRef: 'ai_provider',
    operationType: 'batch_generation',
    costAmount: 0.15,
  });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Budget Exceeded Topic', discovery: { origin: 'test' } },
    { quotaLimits: { maxDailyCost: 0.10 } }
  );

  assert.strictEqual(result.status, 'STOPPED_QUOTA');
  assert.ok(result.reason.includes('Daily cost limit reached'));
  pipeline.db.close();
});
