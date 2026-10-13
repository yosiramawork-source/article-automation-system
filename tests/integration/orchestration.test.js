import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { JobCoordinator } from '../../src/modules/jobCoordinator/index.js';
import { DomainError } from '../../src/core/errors.js';
import { JOB_STATUS, JOB_TYPE } from '../../src/core/constants.js';

test('JobCoordinator: Normal execution path with checkpoints', () => {
  const db = createDatabase({ inMemory: true });
  const jobRepo = new JobRepository(db);
  const eventRepo = new EventRepository(db);
  const coordinator = new JobCoordinator({ jobRepo, eventRepo });

  const job = coordinator.createJob({
    jobType: JOB_TYPE.RESEARCH,
    stage: 'research_gathering',
    dedupeKey: 'res:test_1',
    subjectRefs: { candidateId: 'cand_1' },
  });
  assert.strictEqual(job.job_status, JOB_STATUS.PENDING);
  assert.strictEqual(job.attempt_count, 1);

  const claimed = coordinator.claimNextJob('worker_1');
  assert.strictEqual(claimed.job_id, job.job_id);
  assert.strictEqual(claimed.job_status, JOB_STATUS.CLAIMED);

  const running = coordinator.startExecution(claimed.job_id);
  assert.strictEqual(running.job_status, JOB_STATUS.RUNNING);

  const check = coordinator.saveCheckpoint(running.job_id, { evidenceCount: 3 });
  assert.strictEqual(check.checkpoint_refs.evidenceCount, 3);

  const completed = coordinator.completeExecution(running.job_id, { resultId: 'res_1' });
  assert.strictEqual(completed.job_status, JOB_STATUS.SUCCEEDED);
  assert.strictEqual(completed.checkpoint_refs.resultId, 'res_1');
});

test('JobCoordinator & INV-010: Bounded retry transitions to HOLD after attempt 4, no 5th attempt', () => {
  const db = createDatabase({ inMemory: true });
  const jobRepo = new JobRepository(db);
  const eventRepo = new EventRepository(db);
  const coordinator = new JobCoordinator({ jobRepo, eventRepo });

  const job = coordinator.createJob({
    jobType: JOB_TYPE.QUALITY_GATE,
    stage: 'quality_check',
    dedupeKey: 'gate:test_bounded',
    subjectRefs: { versionId: 'v1' },
  });

  // Attempt 1 failure -> schedules Retry 1 (attempt 2)
  const fail1 = coordinator.handleFailure(job.job_id, new Error('error 1'), { retryable: true });
  assert.strictEqual(fail1.job_status, JOB_STATUS.PENDING);
  assert.strictEqual(fail1.attempt_count, 2);
  assert.strictEqual(fail1.retry_count, 1);

  // Attempt 2 failure -> schedules Retry 2 (attempt 3)
  const fail2 = coordinator.handleFailure(job.job_id, new Error('error 2'), { retryable: true });
  assert.strictEqual(fail2.job_status, JOB_STATUS.PENDING);
  assert.strictEqual(fail2.attempt_count, 3);
  assert.strictEqual(fail2.retry_count, 2);

  // Attempt 3 failure -> schedules Retry 3 (attempt 4)
  const fail3 = coordinator.handleFailure(job.job_id, new Error('error 3'), { retryable: true });
  assert.strictEqual(fail3.job_status, JOB_STATUS.PENDING);
  assert.strictEqual(fail3.attempt_count, 4);
  assert.strictEqual(fail3.retry_count, 3);

  // Attempt 4 failure -> Must transition to HOLD! Max attempts reached!
  const fail4 = coordinator.handleFailure(job.job_id, new Error('error 4'), { retryable: true });
  assert.strictEqual(fail4.job_status, JOB_STATUS.HOLD);
  assert.strictEqual(fail4.attempt_count, 4); // Frozen at 4
  assert.strictEqual(fail4.retry_count, 3);

  // Attempting to start execution on a held job or one exceeding attempt 4 throws
  assert.throws(() => {
    coordinator.startExecution(job.job_id);
  });
});

test('JobCoordinator & RULE-041: Safe stop defers pending work without resetting counters', () => {
  const db = createDatabase({ inMemory: true });
  const jobRepo = new JobRepository(db);
  const eventRepo = new EventRepository(db);
  const coordinator = new JobCoordinator({ jobRepo, eventRepo });

  coordinator.createJob({
    jobType: JOB_TYPE.RESEARCH,
    stage: 'research',
    dedupeKey: 'res:safe_stop_1',
  });

  // Activate safe stop
  coordinator.setSafeStop(true);
  assert.strictEqual(coordinator.claimNextJob(), null, 'Safe stop must prevent job claiming');

  // Defer pending jobs
  const deferred = coordinator.deferRemainingJobs('Daily budget reached');
  assert.strictEqual(deferred.length, 1);
  assert.strictEqual(deferred[0].job_status, JOB_STATUS.DEFERRED);

  // Deactivate safe stop and resume jobs
  coordinator.setSafeStop(false);
  const resumed = coordinator.resumeDeferredJobs();
  assert.strictEqual(resumed.length, 1);
  assert.strictEqual(resumed[0].job_status, JOB_STATUS.PENDING);
  assert.strictEqual(resumed[0].attempt_count, 1, 'Attempt counter must be preserved');
});

test('JobCoordinator: Reclaiming stale/crashed jobs after worker interruption preserves counters and checkpoints', () => {
  const db = createDatabase({ inMemory: true });
  const jobRepo = new JobRepository(db);
  const eventRepo = new EventRepository(db);
  const coordinator = new JobCoordinator({ jobRepo, eventRepo });

  // Job 1: Active job (claimed, lease valid in the future)
  const job1 = coordinator.createJob({
    jobType: JOB_TYPE.RESEARCH,
    stage: 'research',
    dedupeKey: 'job:active_1',
  });
  coordinator.claimNextJob('worker_live');
  coordinator.startExecution(job1.job_id);
  coordinator.saveCheckpoint(job1.job_id, { checkpointData: 'active_check' });

  // Job 2: Stale job (running, but worker died and lease expired)
  const job2 = coordinator.createJob({
    jobType: JOB_TYPE.GENERATION,
    stage: 'drafting',
    dedupeKey: 'job:stale_2',
  });
  coordinator.claimNextJob('worker_dead');
  coordinator.startExecution(job2.job_id);
  coordinator.saveCheckpoint(job2.job_id, { checkpointData: 'saved_research_v1' });

  // Manually expire job2's lease to simulate past expiration
  const expiredTime = new Date(Date.now() - 100000).toISOString();
  db.prepare(`
    UPDATE pipeline_jobs
    SET lease_or_claim = json_set(lease_or_claim, '$.expiresAt', ?)
    WHERE job_id = ?
  `).run(expiredTime, job2.job_id);

  // Job 3: Permanently HELD job (must NEVER be auto-reopened!)
  const job3 = coordinator.createJob({
    jobType: JOB_TYPE.QUALITY_GATE,
    stage: 'gate',
    dedupeKey: 'job:held_3',
  });
  coordinator.handleFailure(job3.job_id, new Error('Policy violation'), { retryable: false });
  assert.strictEqual(jobRepo.findById(job3.job_id).job_status, JOB_STATUS.HOLD);

  // Run recovery for stale jobs
  const now = new Date().toISOString();
  const recovered = coordinator.recoverStaleOrDeferredJobs({ now });

  // Must only recover job2 (the stale crashed job), NOT job1 (active) and NOT job3 (HOLD)
  assert.strictEqual(recovered.length, 1);
  assert.strictEqual(recovered[0].job_id, job2.job_id);
  assert.strictEqual(recovered[0].job_status, JOB_STATUS.PENDING);
  assert.strictEqual(recovered[0].checkpoint_refs.checkpointData, 'saved_research_v1');
  assert.strictEqual(recovered[0].attempt_count, 1);
  assert.strictEqual(recovered[0].last_error.classification, 'CRASH_RECOVERY');

  // Verify job 1 is still RUNNING (not reclaimed)
  const checkJob1 = jobRepo.findById(job1.job_id);
  assert.strictEqual(checkJob1.job_status, JOB_STATUS.RUNNING);

  // Verify job 3 is still HOLD (not reopened)
  const checkJob3 = jobRepo.findById(job3.job_id);
  assert.strictEqual(checkJob3.job_status, JOB_STATUS.HOLD);
});

