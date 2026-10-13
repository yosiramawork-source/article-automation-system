/**
 * E2E Suite: Quality Gate, Bounded Retry & Re-gating
 * Scenarios 04 - 08 from implementation_plan.md Section 16
 */

import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import {
  EDITORIAL_STATUS,
  GATE_DECISION,
  JOB_STATUS,
  WORDPRESS_STATUS,
} from '../../src/core/constants.js';

// Scenario 4: Mandatory quality gate failure (AC-002, RULE-024)
test('E2E Scenario 04: Mandatory quality gate failure stops pipeline and prevents publication', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  pipeline.adapters.generatorAdapter.setFixture('cand_contradict', {
    title: 'Gas Boilers vs Heat Pumps Comparison',
    body: '## Introduction\nThis article only talks about gas boilers without any comparison or versus elements.',
  });

  const cand = pipeline.modules.candidateIntake.intake({
    topic: 'Gas Boilers vs Heat Pumps Comparison',
    discovery: { origin: 'manual' },
  });
  pipeline.db.prepare('UPDATE topic_candidates SET candidate_id = ? WHERE candidate_id = ?').run('cand_contradict', cand.candidate_id);

  const result = await pipeline.runner.runPipelineForCandidate('cand_contradict', { maxRepairRounds: 0 });

  assert.strictEqual(result.status, 'GATE_FAILED');
  assert.strictEqual(result.gateResult.decision, GATE_DECISION.RETRY);
  const pubs = pipeline.repositories.publicationRepo.findByVersionId(result.articleVersion.article_version_id);
  assert.strictEqual(pubs.length, 0);
  pipeline.db.close();
});

// Scenario 5: Retry succeeds (AC-003, RULE-029)
test('E2E Scenario 05: Retry succeeds when repairable defect is fixed within 4 attempts', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true }, wordpress: { defaultStatus: 'publish' } } });

  let generationCount = 0;
  pipeline.adapters.generatorAdapter.generateDraft = async (cand) => {
    generationCount++;
    if (generationCount === 1) {
      return {
        title: 'Solar vs Wind Comparison',
        body: '## Introduction\nOnly talking about solar.',
      };
    }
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

  const { article: modifiedArt, version: v2 } = pipeline.modules.articleWorkspace.createRevisedVersion(
    result.article.article_id,
    {
      title: 'Modified HVAC Title',
      body: 'Completely different content requiring re-gating.',
      materialChange: true,
    }
  );

  assert.strictEqual(modifiedArt.editorial_status, EDITORIAL_STATUS.READY_FOR_GATE);

  assert.throws(() => {
    pipeline.modules.publicationManager.schedulePublication(v2.article_version_id);
  }, /INV-008 Violation/);

  pipeline.db.close();
});
