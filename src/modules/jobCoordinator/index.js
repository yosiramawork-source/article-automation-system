/**
 * MOD-006: Job Coordinator & Orchestrator
 * Implements job lifecycle, claim semantics, checkpoints, bounded retry, and safe stop
 * References: CONTRACT-005 to 009, STATUS-004, RULE-029-032, RULE-037-045, INV-006, INV-010, INV-011
 */

import { generateId } from '../../core/utils.js';
import { DomainError, ValidationError } from '../../core/errors.js';
import { JOB_STATUS, JOB_TYPE, ATTEMPT_RULES } from '../../core/constants.js';

export class JobCoordinator {
  constructor({ jobRepo, eventRepo, config = {} }) {
    this.jobRepo = jobRepo;
    this.eventRepo = eventRepo;
    this.config = config;
    this.safeStopActive = Boolean(config.safeStopActive);
  }

  setSafeStop(active) {
    this.safeStopActive = Boolean(active);
  }

  isSafeStopActive() {
    return this.safeStopActive;
  }

  createJob({ jobType, subjectRefs = {}, stage, priority = 0, dedupeKey, idempotencyKey = null, checkpointRefs = null }) {
    const jobId = generateId('job');
    const job = this.jobRepo.create({
      job_id: jobId,
      job_type: jobType,
      subject_refs: subjectRefs,
      job_status: JOB_STATUS.PENDING,
      stage,
      priority,
      attempt_count: ATTEMPT_RULES.INITIAL_ATTEMPT,
      max_attempts: ATTEMPT_RULES.MAX_ATTEMPTS,
      retry_count: 0,
      checkpoint_refs: checkpointRefs,
      dedupe_key: dedupeKey || `${jobType}:${stage}:${JSON.stringify(subjectRefs)}`,
      idempotency_key: idempotencyKey,
    });

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'JOB_CREATED',
        stage,
        outcome: 'PENDING',
        related_refs: { jobId: job.job_id, ...subjectRefs },
        attempt: job.attempt_count,
        safe_details: { dedupeKey: job.dedupe_key },
      });
    }

    return job;
  }

  claimNextJob(workerId = 'worker_main') {
    if (this.safeStopActive) {
      // Safe stop active: do not claim new jobs
      return null;
    }

    const job = this.jobRepo.claimNextRunnableJob(workerId);
    if (!job) return null;

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'JOB_CLAIMED',
        stage: job.stage,
        outcome: 'CLAIMED',
        related_refs: { jobId: job.job_id, workerId, ...job.subject_refs },
        attempt: job.attempt_count,
        safe_details: { stage: job.stage },
      });
    }

    return job;
  }

  startExecution(jobId) {
    const job = this.jobRepo.findById(jobId);
    if (!job) throw new ValidationError(`Job not found: ${jobId}`);

    // Per STATUS-004: Only PENDING or CLAIMED jobs can be started.
    // HOLD, SUCCEEDED, DEFERRED, or FAILED jobs cannot be started!
    if (job.job_status !== JOB_STATUS.CLAIMED && job.job_status !== JOB_STATUS.PENDING) {
      throw new DomainError(`Cannot start job with status: ${job.job_status}`, 'INVALID_JOB_TRANSITION', {
        jobId,
        status: job.job_status,
      });
    }

    // Verify invariant: attempt count cannot exceed 4
    if (job.attempt_count > ATTEMPT_RULES.MAX_ATTEMPTS) {
      this.jobRepo.setHold(jobId, 'Attempt count exceeded maximum of 4');
      throw new DomainError(`INV-010 Violation: Attempt ${job.attempt_count} exceeds maximum allowed of 4`, 'ATTEMPT_LIMIT_EXCEEDED');
    }

    return this.jobRepo.startJob(jobId);
  }

  saveCheckpoint(jobId, checkpointRefs) {
    const updated = this.jobRepo.updateCheckpoint(jobId, checkpointRefs);
    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'CHECKPOINT_SAVED',
        stage: updated.stage,
        outcome: 'SAVED',
        related_refs: { jobId, ...updated.subject_refs },
        attempt: updated.attempt_count,
        safe_details: { checkpointKeys: Object.keys(checkpointRefs) },
      });
    }
    return updated;
  }

  completeExecution(jobId, checkpointRefs = null) {
    const job = this.jobRepo.completeJob(jobId, checkpointRefs);
    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'JOB_COMPLETED',
        stage: job.stage,
        outcome: 'SUCCEEDED',
        related_refs: { jobId, ...job.subject_refs },
        attempt: job.attempt_count,
        safe_details: { completedAt: job.completed_at },
      });
    }
    return job;
  }

  handleFailure(jobId, error, { retryable = false } = {}) {
    const job = this.jobRepo.findById(jobId);
    if (!job) throw new ValidationError(`Job not found: ${jobId}`);

    const safeError = {
      message: error.message || String(error),
      classification: error.classification || 'INTERNAL_ERROR',
      occurredAt: new Date().toISOString(),
    };

    const updated = this.jobRepo.recordAttemptAndFail(jobId, safeError, { retryable });

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: updated.job_status === JOB_STATUS.HOLD ? 'ERROR' : 'WARN',
        event_type: updated.job_status === JOB_STATUS.HOLD ? 'JOB_HELD' : 'JOB_RETRY_SCHEDULED',
        stage: updated.stage,
        outcome: updated.job_status,
        related_refs: { jobId, ...updated.subject_refs },
        attempt: updated.attempt_count,
        safe_details: {
          error: safeError,
          retryCount: updated.retry_count,
          status: updated.job_status,
        },
      });
    }

    return updated;
  }

  deferRemainingJobs(reason = 'Safe stop or quota limit reached') {
    const pendingJobs = this.jobRepo.findAll({ status: JOB_STATUS.PENDING });
    const deferred = [];
    for (const job of pendingJobs) {
      const def = this.jobRepo.deferJob(job.job_id, reason);
      deferred.push(def);

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'WARN',
          event_type: 'JOB_DEFERRED',
          stage: job.stage,
          outcome: 'DEFERRED',
          related_refs: { jobId: job.job_id, ...job.subject_refs },
          attempt: job.attempt_count,
          safe_details: { reason },
        });
      }
    }
    return deferred;
  }

  resumeDeferredJobs() {
    return this.recoverStaleOrDeferredJobs({ includeDeferredOnly: true });
  }

  recoverStaleOrDeferredJobs({ now = new Date().toISOString(), includeDeferredOnly = false } = {}) {
    const resumed = [];

    // 1. Recover deferred jobs
    const deferred = this.jobRepo.findAll({ status: JOB_STATUS.DEFERRED });
    for (const job of deferred) {
      const stmt = this.jobRepo.db.prepare(`
        UPDATE pipeline_jobs
        SET job_status = 'PENDING', updated_at = ?
        WHERE job_id = ?
      `);
      stmt.run(now, job.job_id);
      const recovered = this.jobRepo.findById(job.job_id);
      resumed.push(recovered);

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'JOB_RESUMED',
          stage: job.stage,
          outcome: 'PENDING',
          related_refs: { jobId: job.job_id, ...job.subject_refs },
          attempt: job.attempt_count,
          safe_details: { previousStatus: 'DEFERRED' },
        });
      }
    }

    if (includeDeferredOnly) {
      return resumed;
    }

    // 2. Recover stale interrupted jobs (CLAIMED or RUNNING with expired lease)
    const staleJobs = this.jobRepo.findStaleJobs(now);
    for (const stale of staleJobs) {
      // Invariant check: HOLD jobs are NEVER automatically reopened!
      if (stale.job_status === JOB_STATUS.HOLD) continue;

      const recovered = this.jobRepo.recoverStaleJob(stale.job_id, 'Worker crashed or lease expired mid-execution');
      resumed.push(recovered);

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'WARN',
          event_type: 'JOB_STALE_RECOVERED',
          stage: stale.stage,
          outcome: 'PENDING',
          related_refs: { jobId: stale.job_id, ...stale.subject_refs },
          attempt: stale.attempt_count,
          safe_details: {
            previousStatus: stale.job_status,
            checkpointRefs: stale.checkpoint_refs,
            attemptCount: stale.attempt_count,
          },
        });
      }
    }

    return resumed;
  }
}
