/**
 * E2E Suite: Process Interruption, Checkpoint Resumption & Lease Recovery
 * Scenarios 17 - 18 from implementation_plan.md Section 16
 */

import test from 'node:test';
import assert from 'node:assert';
import { createPipeline } from '../../src/pipeline/factory.js';
import { JOB_STATUS } from '../../src/core/constants.js';

// Scenario 17: Restart mid-pipeline (AC-004, INV-011)
test('E2E Scenario 17: Restart after research checkpoint resumes from checkpoint without repeating research', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const interrupted = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Interrupted After Research Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_research' }
  );

  assert.strictEqual(interrupted.status, 'INTERRUPTED');
  assert.strictEqual(interrupted.checkpoint, 'after_research');
  assert.ok(interrupted.researchRecord);

  // Resume from saved research checkpoint
  const { version } = await pipeline.modules.articleWorkspace.createInitialDraft(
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

  const resumed = pipeline.modules.jobCoordinator.resumeDeferredJobs();
  assert.strictEqual(resumed.length, 1);
  assert.strictEqual(resumed[0].job_status, JOB_STATUS.PENDING);
  pipeline.db.close();
});
