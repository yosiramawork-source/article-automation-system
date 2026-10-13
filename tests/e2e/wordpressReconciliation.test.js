/**
 * E2E Suite: WordPress Dispatch & Reconciliation
 * Scenarios 09 - 16 from implementation_plan.md Section 16
 */

import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import {
  JOB_STATUS,
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
} from '../../src/core/constants.js';

// Scenario 9: WordPress rejects request (RULE-035)
test('E2E Scenario 09: WordPress request rejection persists FAILED status without confirmation', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.adapters.wpAdapter.setSimulatedError('REJECTION');

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Rejected WP Post',
    discovery: { origin: 'test' },
  });

  assert.strictEqual(result.publicationRecord.request_status, REQUEST_STATUS.FAILED);
  assert.strictEqual(result.publicationRecord.wordpress_status, WORDPRESS_STATUS.ERROR);
  assert.strictEqual(result.publicationRecord.confirmed_at, null);
  pipeline.db.close();
});

// Scenario 10: Response received but external status unconfirmed (INV-012, RULE-035)
test('E2E Scenario 10: Transport success sets RESPONSE_RECORDED and remains UNKNOWN until reconciliation', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Transport Unconfirmed Post', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const dispatched = await pipeline.modules.publicationManager.dispatchPublication(result.publicationRecord.publication_id);
  assert.strictEqual(dispatched.request_status, REQUEST_STATUS.RESPONSE_RECORDED);
  assert.strictEqual(dispatched.wordpress_status, WORDPRESS_STATUS.UNKNOWN);
  assert.strictEqual(dispatched.reconciliation_status, RECONCILIATION_STATUS.PENDING);
  assert.strictEqual(dispatched.confirmed_at, null);
  pipeline.db.close();
});

// Scenario 11: Same article exists before retry (INV-005, RULE-036)
test('E2E Scenario 11: Matching remote post discovered before retry prevents duplicate creation', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true }, wordpress: { defaultStatus: 'publish' } } });

  pipeline.adapters.wpAdapter.setSimulatedError('TIMEOUT');
  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Duplicate Pre-check Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  pipeline.adapters.wpAdapter.clearSimulatedError();
  const reconciled = await pipeline.modules.publicationManager.reconcilePublication(pubId);

  assert.strictEqual(reconciled.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  assert.ok(reconciled.wordpress_post_id);

  assert.strictEqual(pipeline.adapters.wpAdapter.mockRemotePosts.size, 1);
  pipeline.db.close();
});

// Scenario 12: Remote publish succeeds, local recording fails (crash simulation)
test('E2E Scenario 12: Recovery resolves remote publish after local persistence crash without re-dispatching', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true }, wordpress: { defaultStatus: 'publish' } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Crash Recovery Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  pipeline.db.prepare(`
    UPDATE publication_records
    SET request_status = 'UNKNOWN', reconciliation_status = 'PENDING'
    WHERE publication_id = ?
  `).run(pubId);

  const recovered = await pipeline.modules.publicationManager.reconcilePublication(pubId);
  assert.strictEqual(recovered.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(recovered.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  pipeline.db.close();
});

// Scenario 13: Timeout / lost response after possible send (AC-006)
test('E2E Scenario 13: Lost response after send classifies as UNKNOWN and reconciliation PENDING', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });
  pipeline.adapters.wpAdapter.setSimulatedError('TIMEOUT');

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Lost Response Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const timedOut = await pipeline.modules.publicationManager.dispatchPublication(result.publicationRecord.publication_id);
  assert.strictEqual(timedOut.request_status, REQUEST_STATUS.UNKNOWN);
  assert.strictEqual(timedOut.reconciliation_status, RECONCILIATION_STATUS.PENDING);
  pipeline.db.close();
});

// Scenario 14: Reconciliation before resend (RULE-036)
test('E2E Scenario 14: Blind resend forbidden during UNKNOWN state; reconciliation required', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });
  pipeline.adapters.wpAdapter.setSimulatedError('TIMEOUT');

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'No Blind Resend Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  await assert.rejects(async () => {
    await pipeline.modules.publicationManager.dispatchPublication(pubId);
  }, /Must reconcile before redispatching/);

  pipeline.db.close();
});

// Scenario 15: Query/correlation inadequate -> UNRESOLVED / HOLD (INV-005, INV-012)
test('E2E Scenario 15: Inadequate WP query capability marks UNRESOLVED and places job on HOLD', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Inadequate Query Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  pipeline.adapters.wpAdapter.setSimulatedError('QUERY_UNAVAILABLE');
  const unresolved = await pipeline.modules.publicationManager.reconcilePublication(pubId);

  assert.strictEqual(unresolved.reconciliation_status, RECONCILIATION_STATUS.UNRESOLVED);
  const job = pipeline.repositories.jobRepo.findById(unresolved.job_id);
  assert.strictEqual(job.job_status, JOB_STATUS.HOLD);
  pipeline.db.close();
});

// Scenario 16: Local/remote status conflict -> UNRESOLVED (RULE-036)
test('E2E Scenario 16: Conflict between local expectation and remote status yields UNRESOLVED', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true }, wordpress: { defaultStatus: 'publish' } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Conflict Status Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  const remotePost = pipeline.adapters.wpAdapter.mockRemotePosts.get(result.publicationRecord.operation_key);
  remotePost.status = 'draft';

  const conflictPub = await pipeline.modules.publicationManager.reconcilePublication(pubId);
  assert.strictEqual(conflictPub.reconciliation_status, RECONCILIATION_STATUS.UNRESOLVED);
  pipeline.db.close();
});
