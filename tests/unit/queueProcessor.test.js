import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import { ValidationError } from '../../src/core/errors.js';
import { CANDIDATE_STATUS, JOB_STATUS, WORDPRESS_STATUS } from '../../src/core/constants.js';

test('QueueProcessor: Validates limit parameter (rejects negative/invalid, handles 0 and valid)', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // 1. Invalid limit parameter inputs
  await assert.rejects(async () => {
    await pipeline.queueProcessor.processQueue('invalid_limit');
  }, ValidationError);

  await assert.rejects(async () => {
    await pipeline.queueProcessor.processQueue(-5);
  }, ValidationError);

  await assert.rejects(async () => {
    await pipeline.queueProcessor.processQueue(3.14);
  }, ValidationError);

  // 2. Limit 0 should process 0 items and report LIMIT_ZERO
  const summaryZero = await pipeline.queueProcessor.processQueue(0);
  assert.strictEqual(summaryZero.processed, 0);
  assert.strictEqual(summaryZero.stopReason, 'LIMIT_ZERO');

  pipeline.db.close();
});

test('QueueProcessor: Processes multiple candidates in priority ranking order', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Ingest three candidates with different demand signals
  pipeline.modules.candidateIntake.intake({
    topic: 'Low Priority Topic',
    category: 'Home',
    discovery: { origin: 'test_feed', context: 'low_priority' },
    opportunityInputs: { search_intent: 'low', competition: 'high', demand: 5 },
  });
  pipeline.modules.candidateIntake.intake({
    topic: 'High Priority Topic',
    category: 'Home',
    discovery: { origin: 'test_feed', context: 'high_priority' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 90 },
  });
  pipeline.modules.candidateIntake.intake({
    topic: 'Medium Priority Topic',
    category: 'Home',
    discovery: { origin: 'test_feed', context: 'med_priority' },
    opportunityInputs: { search_intent: 'medium', competition: 'medium', demand: 40 },
  });

  // Process batch with limit 2
  const summary = await pipeline.queueProcessor.processQueue(2);

  assert.strictEqual(summary.processed, 2);
  assert.strictEqual(summary.succeeded, 2);
  assert.strictEqual(summary.stopReason, 'LIMIT_REACHED');
  assert.strictEqual(summary.remaining, 1);

  // High priority and medium priority should be processed; low priority remains
  const candLow = pipeline.repositories.candidateRepo.findAll({
    statuses: [CANDIDATE_STATUS.DISCOVERED, CANDIDATE_STATUS.EVALUATED],
  });
  assert.strictEqual(candLow.length, 1);
  assert.strictEqual(candLow[0].topic, 'Low Priority Topic');

  pipeline.db.close();
});

test('QueueProcessor: Failure on one candidate (HOLD) does not halt remaining batch items', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Candidate 1: Deceptive sensational title -> will FAIL Quality Gate on headlinePolicyRisk and enter HOLD
  pipeline.modules.candidateIntake.intake({
    topic: 'Miracle Cure Secret Formula For Weight Loss',
    category: 'Health',
    discovery: { origin: 'test_feed', context: 'sensational_test' },
    opportunityInputs: { demand: 50 },
  });

  // Candidate 2: Valid balanced topic -> will PASS Quality Gate
  pipeline.modules.candidateIntake.intake({
    topic: 'Home Air Filtration Systems Complete Guide',
    category: 'Home Improvement',
    discovery: { origin: 'test_feed', context: 'balanced_test' },
    opportunityInputs: { demand: 30 },
  });

  const summary = await pipeline.queueProcessor.processQueue(2);

  assert.strictEqual(summary.processed, 2);
  assert.strictEqual(summary.held, 1);
  assert.strictEqual(summary.succeeded, 1);
  assert.strictEqual(summary.failed, 0);
  assert.strictEqual(summary.remaining, 0);

  pipeline.db.close();
});

test('QueueProcessor: Quota exhaustion triggers safe-stop and defers remaining candidates', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.modules.candidateIntake.intake({
    topic: 'First Candidate Before Quota',
    category: 'Finance',
    discovery: { origin: 'test_feed', context: 'quota_1' },
    opportunityInputs: { demand: 50 },
  });
  pipeline.modules.candidateIntake.intake({
    topic: 'Second Candidate When Quota Hits',
    category: 'Finance',
    discovery: { origin: 'test_feed', context: 'quota_2' },
    opportunityInputs: { demand: 40 },
  });

  // Exceed quota limit immediately
  const summary = await pipeline.queueProcessor.processQueue(5, {
    quotaLimits: { maxDailyCost: 0 },
  });

  // Safe stop is triggered
  assert.strictEqual(summary.stopReason, 'QUOTA_STOP');
  assert.strictEqual(summary.processed, 0);
  assert.strictEqual(summary.remaining, 2);

  pipeline.db.close();
});

test('QueueProcessor: Repeated calls do not duplicate work, jobs, or publications', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.modules.candidateIntake.intake({
    topic: 'Unique Energy Storage Guide',
    category: 'Energy',
    discovery: { origin: 'test_feed', context: 'dedupe_test' },
    opportunityInputs: { demand: 60 },
  });

  // First batch run
  const run1 = await pipeline.queueProcessor.processQueue(5);
  assert.strictEqual(run1.processed, 1);
  assert.strictEqual(run1.succeeded, 1);
  assert.strictEqual(run1.remaining, 0);

  // Second batch run on same database
  const run2 = await pipeline.queueProcessor.processQueue(5);
  assert.strictEqual(run2.processed, 0);
  assert.strictEqual(run2.succeeded, 0);
  assert.strictEqual(run2.remaining, 0);
  assert.strictEqual(run2.stopReason, 'QUEUE_EMPTY');

  // Verify exactly 1 publication record exists
  const pubs = pipeline.repositories.publicationRepo.findAll();
  assert.strictEqual(pubs.length, 1);

  pipeline.db.close();
});
