/**
 * Batch Queue Processor (Pipeline Batch Execution Engine)
 * Sequentially processes eligible topic candidates and recovers pending jobs
 * bounded by a specified limit and operational safety policies.
 * References: PRD FR-003, FR-004, FR-011, RULES RULE-003, RULE-004, RULE-041, INV-010
 */

import { ValidationError } from '../core/errors.js';
import { CANDIDATE_STATUS, JOB_STATUS } from '../core/constants.js';

export class QueueProcessor {
  constructor({
    candidateRepo,
    jobRepo,
    publicationRepo,
    ranking,
    runner,
    jobCoordinator,
    auditReporting,
    eventRepo,
  }) {
    this.candidateRepo = candidateRepo;
    this.jobRepo = jobRepo;
    this.publicationRepo = publicationRepo;
    this.ranking = ranking;
    this.runner = runner;
    this.jobCoordinator = jobCoordinator;
    this.auditReporting = auditReporting;
    this.eventRepo = eventRepo;
  }

  async processQueue(rawLimit = 5, options = {}) {
    // 1. Validate limit input
    if (rawLimit === undefined || rawLimit === null) {
      rawLimit = 5;
    }

    const limit = Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 0 || isNaN(limit)) {
      throw new ValidationError(`Invalid limit parameter: "${rawLimit}". Must be a non-negative integer.`);
    }

    // 2. Recover stale or deferred worker claims first (INV-011)
    if (this.jobCoordinator) {
      this.jobCoordinator.recoverStaleOrDeferredJobs();
    }

    // Helper to calculate remaining eligible candidates in queue
    const countRemaining = () => {
      const candidates = this.candidateRepo.findAll({
        statuses: [CANDIDATE_STATUS.DISCOVERED, CANDIDATE_STATUS.EVALUATED],
      });
      return candidates.filter((c) => {
        const job = this.jobRepo.findByDedupeKey(`pipeline:${c.candidate_id}`);
        return !job || job.job_status === JOB_STATUS.PENDING;
      }).length;
    };

    if (limit === 0) {
      return {
        processed: 0,
        succeeded: 0,
        held: 0,
        failed: 0,
        skipped: 0,
        remaining: countRemaining(),
        stopReason: 'LIMIT_ZERO',
      };
    }

    let processed = 0;
    let succeeded = 0;
    let held = 0;
    let failed = 0;
    let skipped = 0;
    let stopReason = 'QUEUE_EMPTY';

    const quotaLimits = options.quotaLimits || {};

    while (processed < limit) {
      // 3. Safe-stop quota check before each iteration (RULE-041)
      if (this.auditReporting) {
        const quotaCheck = this.auditReporting.checkQuotaLimits(quotaLimits);
        if (quotaCheck.quotaExceeded) {
          this.jobCoordinator.setSafeStop(true);
          this.jobCoordinator.deferRemainingJobs(quotaCheck.reason);
          stopReason = 'QUOTA_STOP';
          break;
        }
      }

      // 4. Fetch eligible candidates
      const unworkedCandidates = this.candidateRepo.findAll({
        statuses: [CANDIDATE_STATUS.DISCOVERED, CANDIDATE_STATUS.EVALUATED],
      });

      // Filter out candidates that already have an active/completed job
      const eligible = unworkedCandidates.filter((c) => {
        const job = this.jobRepo.findByDedupeKey(`pipeline:${c.candidate_id}`);
        if (!job) return true;
        // If job is PENDING, it is recoverable work
        return job.job_status === JOB_STATUS.PENDING;
      });

      if (eligible.length === 0) {
        stopReason = 'QUEUE_EMPTY';
        break;
      }

      // 5. Prioritize via pure opportunity ranking (RULE-003, RULE-004)
      const rankedCandidates = this.ranking.evaluateAndRank(eligible);
      const nextCandidate = rankedCandidates[0];

      // 6. Execute pipeline for the chosen candidate
      processed++;
      let runResult;
      try {
        runResult = await this.runner.runPipelineForCandidate(nextCandidate, options);
      } catch {
        // Unexpected system/network error during item execution
        failed++;
        // Continue to next candidate unless quota/system stopped
        continue;
      }

      // 7. Track outcome counts
      if (runResult.status === 'COMPLETE') {
        succeeded++;
      } else if (runResult.status === 'HOLD' || runResult.decision === 'HOLD') {
        held++;
      } else if (runResult.status === 'SKIPPED') {
        skipped++;
      } else if (runResult.status === 'STOPPED_QUOTA') {
        skipped++;
        stopReason = 'QUOTA_STOP';
        break;
      } else {
        // Failure without complete or hold
        failed++;
      }

      if (processed >= limit) {
        stopReason = 'LIMIT_REACHED';
        break;
      }
    }

    const remaining = countRemaining();

    return {
      processed,
      succeeded,
      held,
      failed,
      skipped,
      remaining,
      stopReason,
    };
  }
}
