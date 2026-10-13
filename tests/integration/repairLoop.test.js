import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { ResearchRepository } from '../../src/storage/repositories/researchRepo.js';
import { GateRepository } from '../../src/storage/repositories/gateRepo.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { CostRepository } from '../../src/storage/repositories/costRepo.js';
import { GeneratorAdapter } from '../../src/modules/adapters/generatorAdapter.js';
import { ArticleWorkspace } from '../../src/modules/articleWorkspace/index.js';
import { QualityRepairManager } from '../../src/modules/qualityRepair/index.js';
import { JobCoordinator } from '../../src/modules/jobCoordinator/index.js';
import { GATE_DECISION, EDITORIAL_STATUS, JOB_TYPE } from '../../src/core/constants.js';

test('Integration: Bounded repair loop succeeds on Version 2 within attempt limits', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const jobRepo = new JobRepository(db);
  const eventRepo = new EventRepository(db);
  const costRepo = new CostRepository(db);
  const generatorAdapter = new GeneratorAdapter();

  const coordinator = new JobCoordinator({ jobRepo, eventRepo });
  const workspace = new ArticleWorkspace({
    articleRepo,
    candidateRepo,
    eventRepo,
    costRepo,
    generatorAdapter,
  });
  const gateManager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
    jobCoordinator: coordinator,
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_repair_1',
    topic: 'Attic Insulation Guide',
    dedupe_key: 'attic-insulation-guide',
  });

  // Create job
  const job = coordinator.createJob({
    jobType: JOB_TYPE.QUALITY_GATE,
    stage: 'quality_review',
    dedupeKey: `gate:${cand.candidate_id}`,
    subjectRefs: { candidateId: cand.candidate_id },
  });

  // Step 1: Draft Version 1 without research (will fail check 1)
  const { article, version: v1 } = await workspace.createInitialDraft(cand.candidate_id, []);
  assert.strictEqual(v1.version_number, 1);

  // Evaluate V1 at attempt 1
  const gate1 = gateManager.evaluateVersion(v1.article_version_id, { attemptCount: job.attempt_count });
  assert.strictEqual(gate1.decision, GATE_DECISION.RETRY);

  // Step 2: Handle failure in coordinator -> schedules Retry 1 (attempt 2)
  const retryingJob = coordinator.handleFailure(job.job_id, new Error('Gate check 1 failed'), { retryable: true });
  assert.strictEqual(retryingJob.attempt_count, 2);
  assert.strictEqual(retryingJob.retry_count, 1);

  // Step 3: Perform research and repair by creating Version 2
  const res = researchRepo.create({
    research_id: 'res_repair_1',
    candidate_id: cand.candidate_id,
    source: { url: 'https://energy.gov/insulation' },
    evidence_items: [{ claim_ref: 'c1', support: 'verified attic R-values' }],
    verification_status: 'SUFFICIENT',
  });

  const { version: v2 } = workspace.createRevisedVersion(article.article_id, {
    title: 'Complete Attic Insulation Guide: Save on Heating & Cooling',
    body: '## Introduction\nAttic insulation is essential for year-round energy efficiency.\n\n## Practical Steps\n1. Measure existing depth.\n2. Add fiberglass or cellulose.\n\n## Conclusion\nEnjoy lower utility bills.',
    changeSummary: 'Attached verified DOE research and expanded sections',
    researchRefs: [res.research_id],
    materialChange: true,
  });
  assert.strictEqual(v2.version_number, 2);

  // Step 4: Re-evaluate Gate on Version 2 at attempt 2
  const gate2 = gateManager.evaluateVersion(v2.article_version_id, {
    attemptCount: retryingJob.attempt_count,
    priorGateResultId: gate1.gate_result_id,
  });
  assert.strictEqual(gate2.decision, GATE_DECISION.PASS);

  // Final check: Article is now approved for publication
  const finalArticle = articleRepo.findArticleById(article.article_id);
  assert.strictEqual(finalArticle.editorial_status, EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION);
  assert.strictEqual(finalArticle.current_version_id, v2.article_version_id);
});
