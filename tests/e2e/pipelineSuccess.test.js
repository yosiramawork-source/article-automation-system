/**
 * E2E Suite: Pipeline Success & Eligibility
 * Scenarios 01 - 03 from implementation_plan.md Section 16
 */

import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import {
  CANDIDATE_STATUS,
  GATE_DECISION,
  JOB_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
} from '../../src/core/constants.js';

// Scenario 1: Success path (AC-001)
test('E2E Scenario 01: Success path through candidate -> research -> version -> gate PASS -> WP publish -> reconciliation', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true }, wordpress: { defaultStatus: 'publish' } } });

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
