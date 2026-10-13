/**
 * Comprehensive End-to-End Test Suite
 * Covers all 22 scenarios from implementation_plan.md Section 16
 * Directly exercises real core pipeline and storage modules
 */

import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import {
  CANDIDATE_STATUS,
  EDITORIAL_STATUS,
  GATE_DECISION,
  JOB_STATUS,
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
} from '../../src/core/constants.js';
import { TimeoutError, PublicationError } from '../../src/core/errors.js';

// Scenario 1: Success path (AC-001)
test('E2E Scenario 01: Success path through candidate -> research -> version -> gate PASS -> WP publish -> reconciliation', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'How to Build an Efficient Home Compost System',
    category: 'Gardening',
    discovery: { origin: 'reader_forum', context: 'organic methods' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 20 },
  });

  assert.strictEqual(result.status, 'COMPLETE');
  assert.strictEqual(result.gateResult.decision, GATE_DECISION.PASS);
  assert.strictEqual(result.publicationRecord.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(result.publicationRecord.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  assert.ok(result.publicationRecord.wordpress_post_id);
  assert.strictEqual(result.job.job_status, JOB_STATUS.SUCCEEDED);
  pipeline.db.close();
});

// Scenario 2: Candidate fails eligibility (RULE-004)
test('E2E Scenario 02: Candidate fails eligibility; next eligible candidate is selected', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Candidate 1: High rank but placed on HOLD
  const c1 = pipeline.modules.candidateIntake.intake({
    topic: 'High Rank Ineligible Topic',
    discovery: { origin: 'search' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 25 },
  });
  pipeline.modules.ranking.evaluateAndRank([c1]);
  pipeline.repositories.candidateRepo.updateStatus(c1.candidate_id, CANDIDATE_STATUS.HOLD, 'Legal copyright hold');

  // Candidate 2: Next eligible candidate
  const c2 = pipeline.modules.candidateIntake.intake({
    topic: 'Eligible Second Topic',
    discovery: { origin: 'search' },
    opportunityInputs: { search_intent: 'medium', competition: 'low', demand: 10 },
  });
  pipeline.modules.ranking.evaluateAndRank([c2]);

  const selected = pipeline.modules.ranking.selectNextEligibleCandidate();
  assert.strictEqual(selected.candidate_id, c2.candidate_id, 'Must select c2, skipping held c1');
  assert.strictEqual(selected.candidate_status, CANDIDATE_STATUS.SELECTED);
  pipeline.db.close();
});

// Scenario 3: Evidence inadequate (RULE-007, QCR-001)
test('E2E Scenario 03: Insufficient evidence for material claims halts pipeline', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    {
      topic: 'Unsubstantiated Miracle Cure',
      discovery: { origin: 'trend' },
    },
    {
      plannedClaims: ['claim_unverifiable_miracle_cure'],
    }
  );

  assert.strictEqual(result.status, 'INSUFFICIENT_EVIDENCE');
  assert.strictEqual(result.researchRecord.verification_status, 'INSUFFICIENT');
  assert.strictEqual(result.job.job_status, JOB_STATUS.HOLD);
  pipeline.db.close();
});

// Scenario 4: Mandatory quality gate failure (AC-002, RULE-024)
test('E2E Scenario 04: Mandatory quality gate failure stops pipeline and prevents publication', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Configure generator to output body with contradiction
  pipeline.adapters.generatorAdapter.setFixture('cand_contradict', {
    title: 'Gas Boilers vs Heat Pumps Comparison',
    body: '## Introduction\nThis article only talks about gas boilers without any comparison or versus elements.',
  });

  const cand = pipeline.modules.candidateIntake.intake({
    topic: 'Gas Boilers vs Heat Pumps Comparison',
    discovery: { origin: 'manual' },
  });
  // Override ID for fixture match
  pipeline.db.prepare('UPDATE topic_candidates SET candidate_id = ? WHERE candidate_id = ?').run('cand_contradict', cand.candidate_id);

  const result = await pipeline.runner.runPipelineForCandidate('cand_contradict', { maxRepairRounds: 0 });

  assert.strictEqual(result.status, 'GATE_FAILED');
  assert.strictEqual(result.gateResult.decision, GATE_DECISION.RETRY);
  // Verify no publication record created
  const pubs = pipeline.repositories.publicationRepo.findByVersionId(result.articleVersion.article_version_id);
  assert.strictEqual(pubs.length, 0);
  pipeline.db.close();
});

// Scenario 5: Retry succeeds (AC-003, RULE-029)
test('E2E Scenario 05: Retry succeeds when repairable defect is fixed within 4 attempts', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  let generationCount = 0;
  pipeline.adapters.generatorAdapter.generateDraft = async (cand) => {
    generationCount++;
    if (generationCount === 1) {
      // First try has contradictory title vs body (repairable)
      return {
        title: 'Solar vs Wind Comparison',
        body: '## Introduction\nOnly talking about solar.',
      };
    }
    // Repaired version
    return {
      title: 'Solar vs Wind Comparison Guide',
      body: '## Introduction\nComparing solar versus wind power in detail.\n\n## Practical Steps\n1. Analyze wind.\n2. Analyze solar.\n\n## Conclusion\nBalanced summary.',
    };
  };

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Solar vs Wind Comparison',
    discovery: { origin: 'test' },
  });

  assert.strictEqual(result.status, 'COMPLETE');
  assert.strictEqual(result.gateResult.decision, GATE_DECISION.PASS);
  assert.strictEqual(result.publicationRecord.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  pipeline.db.close();
});

// Scenario 6: Retry exhausted -> HOLD (AC-003, INV-010)
test('E2E Scenario 06: Retry exhausted after attempt 4 transitions to HOLD, attempt 5 never started', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Always return invalid draft
  pipeline.adapters.generatorAdapter.generateDraft = async () => ({
    title: 'Model X vs Model Y Comparison',
    body: '## Introduction\nOnly model X discussed, no comparison or versus.',
  });

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Model X vs Model Y Comparison',
    discovery: { origin: 'test' },
  });

  assert.strictEqual(result.status, 'GATE_FAILED');
  assert.strictEqual(result.job.job_status, JOB_STATUS.HOLD);
  assert.strictEqual(result.job.attempt_count, 4, 'Must freeze at attempt 4');
  pipeline.db.close();
});

// Scenario 7: Explicit HOLD for permanent policy violation (RULE-022, RULE-027)
test('E2E Scenario 07: Explicit HOLD for permanent policy violation stops immediately', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.adapters.generatorAdapter.generateDraft = async () => ({
    title: 'Secret Trick to Get Rich Overnight with Guaranteed 100% Cure',
    body: '## Introduction\nScam text.',
  });

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Deceptive Offer Topic',
    discovery: { origin: 'spam_lead' },
  });

  assert.strictEqual(result.status, 'GATE_FAILED');
  assert.strictEqual(result.decision, GATE_DECISION.HOLD);
  assert.strictEqual(result.article.editorial_status, EDITORIAL_STATUS.HOLD);
  pipeline.db.close();
});

// Scenario 8: Article changes after PASS (INV-008, RULE-017)
test('E2E Scenario 08: Material article change invalidates prior PASS gate approval', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'HVAC Duct Maintenance',
    discovery: { origin: 'home' },
  });
  assert.strictEqual(result.status, 'COMPLETE');
  assert.strictEqual(result.article.editorial_status, EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION);

  // Material modification creates Version 2
  const { article: modifiedArt, version: v2 } = pipeline.modules.articleWorkspace.createRevisedVersion(
    result.article.article_id,
    {
      title: 'Modified HVAC Title',
      body: 'Completely different content requiring re-gating.',
      materialChange: true,
    }
  );

  // Editorial status MUST be reverted to READY_FOR_GATE
  assert.strictEqual(modifiedArt.editorial_status, EDITORIAL_STATUS.READY_FOR_GATE);

  // Attempting to schedule v2 without a new gate PASS must fail
  assert.throws(() => {
    pipeline.modules.publicationManager.schedulePublication(v2.article_version_id);
  }, /INV-008 Violation/);

  pipeline.db.close();
});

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

  // Manually run up to dispatch without reconciliation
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
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Run pipeline to timeout
  pipeline.adapters.wpAdapter.setSimulatedError('TIMEOUT');
  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Duplicate Pre-check Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  // Clear error and reconcile: queries remote WP, finds existing post!
  pipeline.adapters.wpAdapter.clearSimulatedError();
  const reconciled = await pipeline.modules.publicationManager.reconcilePublication(pubId);

  assert.strictEqual(reconciled.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  assert.ok(reconciled.wordpress_post_id);

  // Verify only 1 remote post was created, never duplicated
  assert.strictEqual(pipeline.adapters.wpAdapter.mockRemotePosts.size, 1);
  pipeline.db.close();
});

// Scenario 12: Remote publish succeeds, local recording fails (crash simulation)
test('E2E Scenario 12: Recovery resolves remote publish after local persistence crash without re-dispatching', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Crash Recovery Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  // Simulate local database crash by setting record back to UNKNOWN
  pipeline.db.prepare(`
    UPDATE publication_records
    SET request_status = 'UNKNOWN', reconciliation_status = 'PENDING'
    WHERE publication_id = ?
  `).run(pubId);

  // Recovery runs reconciliation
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

  // Blind resend rejected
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

  // Simulate query failure
  pipeline.adapters.wpAdapter.setSimulatedError('QUERY_UNAVAILABLE');
  const unresolved = await pipeline.modules.publicationManager.reconcilePublication(pubId);

  assert.strictEqual(unresolved.reconciliation_status, RECONCILIATION_STATUS.UNRESOLVED);
  const job = pipeline.repositories.jobRepo.findById(unresolved.job_id);
  assert.strictEqual(job.job_status, JOB_STATUS.HOLD);
  pipeline.db.close();
});

// Scenario 16: Local/remote status conflict -> UNRESOLVED (RULE-036)
test('E2E Scenario 16: Conflict between local expectation and remote status yields UNRESOLVED', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Conflict Status Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  // Alter remote status to 'draft' instead of expected 'publish'
  const remotePost = pipeline.adapters.wpAdapter.mockRemotePosts.get(result.publicationRecord.operation_key);
  remotePost.status = 'draft';

  const conflictPub = await pipeline.modules.publicationManager.reconcilePublication(pubId);
  assert.strictEqual(conflictPub.reconciliation_status, RECONCILIATION_STATUS.UNRESOLVED);
  pipeline.db.close();
});

// Scenario 17: Restart mid-pipeline (AC-004, INV-011)
test('E2E Scenario 17: Restart after research checkpoint resumes from checkpoint without repeating research', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Interrupt after research
  const interrupted = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Interrupted After Research Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_research' }
  );

  assert.strictEqual(interrupted.status, 'INTERRUPTED');
  assert.strictEqual(interrupted.checkpoint, 'after_research');
  assert.ok(interrupted.researchRecord);

  // Simulate restart by continuing from saved research
  const { article, version } = await pipeline.modules.articleWorkspace.createInitialDraft(
    interrupted.job.subject_refs.candidateId,
    [interrupted.researchRecord],
    interrupted.job.job_id
  );
  assert.ok(version);
  assert.strictEqual(version.research_refs[0], interrupted.researchRecord.research_id);
  pipeline.db.close();
});

// Scenario 18: Recovery of stale job (INV-011)
test('E2E Scenario 18: Stale or deferred job recovered and resumed safely', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const job = pipeline.modules.jobCoordinator.createJob({
    jobType: 'RESEARCH',
    stage: 'research',
    dedupeKey: 'job:stale:1',
  });

  pipeline.modules.jobCoordinator.deferRemainingJobs('Temporary outage');
  const deferred = pipeline.repositories.jobRepo.findById(job.job_id);
  assert.strictEqual(deferred.job_status, JOB_STATUS.DEFERRED);

  // Recover
  const resumed = pipeline.modules.jobCoordinator.resumeDeferredJobs();
  assert.strictEqual(resumed.length, 1);
  assert.strictEqual(resumed[0].job_status, JOB_STATUS.PENDING);
  pipeline.db.close();
});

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

  // Local candidate intake and ranking worked
  assert.ok(cand);

  // But dispatching to live WP with missing config fails safely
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
    related_refs: { auth_token: 'Bearer sk-super-secret-token-12345' },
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
