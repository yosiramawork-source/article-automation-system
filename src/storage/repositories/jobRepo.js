/**
 * Pipeline Job Repository
 * Handles ENTITY-006 Pipeline Job (INV-006, INV-010, INV-011, STATUS-004)
 */

import { ValidationError, DomainError } from '../../core/errors.js';
import { JOB_STATUS, JOB_TYPE, ATTEMPT_RULES } from '../../core/constants.js';

export class JobRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(job) {
    if (!job.job_id || !job.job_type || !job.stage || !job.dedupe_key) {
      throw new ValidationError('Missing required fields for pipeline job', { job });
    }

    if (!Object.values(JOB_TYPE).includes(job.job_type)) {
      throw new ValidationError(`Invalid job type: ${job.job_type}`);
    }

    // Check if an active job with same dedupe_key already exists
    const active = this.db.prepare(`
      SELECT * FROM pipeline_jobs
      WHERE dedupe_key = ? AND job_status IN ('PENDING', 'CLAIMED', 'RUNNING')
    `).get(job.dedupe_key);

    if (active) {
      throw new DomainError(`Active job already exists for dedupe key: ${job.dedupe_key}`, 'DUPLICATE_JOB_ERROR', {
        existingJobId: active.job_id,
      });
    }

    const now = new Date().toISOString();
    const attemptCount = job.attempt_count ?? ATTEMPT_RULES.INITIAL_ATTEMPT; // default 1
    const retryCount = job.retry_count ?? (attemptCount - 1); // default 0

    if (attemptCount > ATTEMPT_RULES.MAX_ATTEMPTS) {
      throw new ValidationError(`INV-010 Violation: Cannot create job with attempt_count > ${ATTEMPT_RULES.MAX_ATTEMPTS}`);
    }

    const stmt = this.db.prepare(`
      INSERT INTO pipeline_jobs (
        job_id, job_type, subject_refs, job_status, stage, priority,
        attempt_count, max_attempts, retry_count, checkpoint_refs,
        dedupe_key, idempotency_key, lease_or_claim, last_error,
        next_eligible_at, created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      job.job_id,
      job.job_type,
      JSON.stringify(job.subject_refs || {}),
      job.job_status || JOB_STATUS.PENDING,
      job.stage,
      job.priority || 0,
      attemptCount,
      ATTEMPT_RULES.MAX_ATTEMPTS, // strictly 4
      retryCount,
      job.checkpoint_refs ? JSON.stringify(job.checkpoint_refs) : null,
      job.dedupe_key,
      job.idempotency_key || null,
      job.lease_or_claim ? JSON.stringify(job.lease_or_claim) : null,
      job.last_error ? JSON.stringify(job.last_error) : null,
      job.next_eligible_at || null,
      job.created_at || now,
      job.updated_at || now,
      job.completed_at || null
    );

    return this.findById(job.job_id);
  }

  findById(jobId) {
    const row = this.db.prepare('SELECT * FROM pipeline_jobs WHERE job_id = ?').get(jobId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findByDedupeKey(dedupeKey) {
    const row = this.db.prepare('SELECT * FROM pipeline_jobs WHERE dedupe_key = ? ORDER BY created_at DESC LIMIT 1').get(dedupeKey);
    if (!row) return null;
    return this._mapRow(row);
  }

  findAll(filter = {}) {
    let sql = 'SELECT * FROM pipeline_jobs';
    const params = [];
    if (filter.status) {
      sql += ' WHERE job_status = ?';
      params.push(filter.status);
    }
    sql += ' ORDER BY priority DESC, created_at ASC';
    const rows = this.db.prepare(sql).all(...params);
    return rows.map((r) => this._mapRow(r));
  }

  claimNextRunnableJob(workerId = 'worker_default') {
    return this.db.transaction((db) => {
      const now = new Date().toISOString();
      const row = db.prepare(`
        SELECT * FROM pipeline_jobs
        WHERE job_status = 'PENDING'
          AND (next_eligible_at IS NULL OR next_eligible_at <= ?)
        ORDER BY priority DESC, created_at ASC
        LIMIT 1
      `).get(now);

      if (!row) return null;

      const lease = {
        workerId,
        claimedAt: now,
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      };

      db.prepare(`
        UPDATE pipeline_jobs
        SET job_status = 'CLAIMED', lease_or_claim = ?, updated_at = ?
        WHERE job_id = ?
      `).run(JSON.stringify(lease), now, row.job_id);

      return this.findById(row.job_id);
    });
  }

  startJob(jobId) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE pipeline_jobs
      SET job_status = 'RUNNING', updated_at = ?
      WHERE job_id = ?
    `).run(now, jobId);
    return this.findById(jobId);
  }

  completeJob(jobId, checkpointRefs = null) {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE pipeline_jobs
      SET job_status = 'SUCCEEDED',
          checkpoint_refs = COALESCE(?, checkpoint_refs),
          completed_at = ?,
          updated_at = ?
      WHERE job_id = ?
    `);
    stmt.run(checkpointRefs ? JSON.stringify(checkpointRefs) : null, now, now, jobId);
    return this.findById(jobId);
  }

  recordAttemptAndFail(jobId, error, { retryable = false } = {}) {
    return this.db.transaction((db) => {
      const job = this.findById(jobId);
      if (!job) throw new ValidationError(`Job not found: ${jobId}`);

      const now = new Date().toISOString();
      const currentAttempt = job.attempt_count;

      if (!retryable || currentAttempt >= ATTEMPT_RULES.MAX_ATTEMPTS) {
        // Ceiling reached or non-retryable: transition to HOLD
        db.prepare(`
          UPDATE pipeline_jobs
          SET job_status = 'HOLD',
              last_error = ?,
              updated_at = ?
          WHERE job_id = ?
        `).run(JSON.stringify(error), now, jobId);
      } else {
        // Increment attempt count for next try
        const nextAttempt = currentAttempt + 1;
        const nextRetry = nextAttempt - 1;

        db.prepare(`
          UPDATE pipeline_jobs
          SET job_status = 'PENDING',
              attempt_count = ?,
              retry_count = ?,
              last_error = ?,
              updated_at = ?
          WHERE job_id = ?
        `).run(nextAttempt, nextRetry, JSON.stringify(error), now, jobId);
      }

      return this.findById(jobId);
    });
  }

  deferJob(jobId, reason) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE pipeline_jobs
      SET job_status = 'DEFERRED',
          last_error = ?,
          updated_at = ?
      WHERE job_id = ?
    `).run(JSON.stringify({ reason }), now, jobId);
    return this.findById(jobId);
  }

  setHold(jobId, reason) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE pipeline_jobs
      SET job_status = 'HOLD',
          last_error = ?,
          updated_at = ?
      WHERE job_id = ?
    `).run(JSON.stringify({ reason, holdAt: now }), now, jobId);
    return this.findById(jobId);
  }

  updateCheckpoint(jobId, checkpointRefs) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE pipeline_jobs
      SET checkpoint_refs = ?, updated_at = ?
      WHERE job_id = ?
    `).run(JSON.stringify(checkpointRefs), now, jobId);
    return this.findById(jobId);
  }

  findStaleJobs(now = new Date().toISOString()) {
    const rows = this.db.prepare(`
      SELECT * FROM pipeline_jobs
      WHERE job_status IN ('CLAIMED', 'RUNNING')
    `).all();

    const stale = [];
    for (const r of rows) {
      const job = this._mapRow(r);
      const lease = job.lease_or_claim;
      // If lease is missing or expired, it is stale
      if (!lease || !lease.expiresAt || lease.expiresAt <= now) {
        stale.push(job);
      }
    }
    return stale;
  }

  recoverStaleJob(jobId, recoveryReason = 'Worker lease expired; reclaimed for recovery') {
    const now = new Date().toISOString();
    return this.db.transaction((db) => {
      const job = this.findById(jobId);
      if (!job) throw new ValidationError(`Job not found: ${jobId}`);
      if (job.job_status === 'HOLD' || job.job_status === 'SUCCEEDED') {
        throw new ValidationError(`Cannot recover job in status ${job.job_status}`);
      }

      const lastError = {
        message: recoveryReason,
        classification: 'CRASH_RECOVERY',
        recoveredAt: now,
        previousState: job.job_status,
      };

      db.prepare(`
        UPDATE pipeline_jobs
        SET job_status = 'PENDING',
            lease_or_claim = NULL,
            last_error = ?,
            updated_at = ?
        WHERE job_id = ?
      `).run(JSON.stringify(lastError), now, jobId);

      return this.findById(jobId);
    });
  }

  _mapRow(row) {
    return {
      job_id: row.job_id,
      job_type: row.job_type,
      subject_refs: JSON.parse(row.subject_refs),
      job_status: row.job_status,
      stage: row.stage,
      priority: row.priority,
      attempt_count: row.attempt_count,
      max_attempts: row.max_attempts,
      retry_count: row.retry_count,
      checkpoint_refs: row.checkpoint_refs ? JSON.parse(row.checkpoint_refs) : null,
      dedupe_key: row.dedupe_key,
      idempotency_key: row.idempotency_key,
      lease_or_claim: row.lease_or_claim ? JSON.parse(row.lease_or_claim) : null,
      last_error: row.last_error ? JSON.parse(row.last_error) : null,
      next_eligible_at: row.next_eligible_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      completed_at: row.completed_at,
    };
  }
}
