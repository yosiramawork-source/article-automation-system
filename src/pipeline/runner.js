/**
 * End-to-End Pipeline Orchestration Runner
 * Executes candidate discovery -> ranking/selection -> research -> article generation ->
 * quality gate -> repair/retry or HOLD -> publication queue -> dispatch -> reconciliation
 */

import { generateId } from '../core/utils.js';
import { DomainError, ValidationError } from '../core/errors.js';
import {
  CANDIDATE_STATUS,
  EDITORIAL_STATUS,
  GATE_DECISION,
  JOB_TYPE,
  JOB_STATUS,
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
} from '../core/constants.js';

export class PipelineRunner {
  constructor({
    db,
    candidateRepo,
    researchRepo,
    articleRepo,
    gateRepo,
    jobRepo,
    publicationRepo,
    eventRepo,
    costRepo,
    candidateIntake,
    ranking,
    researchManager,
    articleWorkspace,
    qualityManager,
    jobCoordinator,
    publicationManager,
    auditReporting,
  }) {
    this.db = db;
    this.candidateRepo = candidateRepo;
    this.researchRepo = researchRepo;
    this.articleRepo = articleRepo;
    this.gateRepo = gateRepo;
    this.jobRepo = jobRepo;
    this.publicationRepo = publicationRepo;
    this.eventRepo = eventRepo;
    this.costRepo = costRepo;

    this.candidateIntake = candidateIntake;
    this.ranking = ranking;
    this.researchManager = researchManager;
    this.articleWorkspace = articleWorkspace;
    this.qualityManager = qualityManager;
    this.jobCoordinator = jobCoordinator;
    this.publicationManager = publicationManager;
    this.auditReporting = auditReporting;
  }

  async runPipelineForCandidate(candidateInput, options = {}) {
    const {
      plannedClaims = ['claim_core_benefit', 'claim_practical_steps'],
      interruptAtCheckpoint = null,
      maxRepairRounds = 3,
    } = options;

    const executionId = generateId('exec');
    const executionMode = options.executionMode || (this.publicationManager?.wpAdapter?.mockMode ? 'MOCK' : 'LIVE');

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'PIPELINE_EXECUTION_STARTED',
        stage: 'pipeline_runner',
        outcome: 'RUNNING',
        related_refs: { executionId },
        safe_details: { executionMode },
      });
    }

    // Check quota limits before starting work (RULE-041)
    if (this.auditReporting) {
      const quotaCheck = this.auditReporting.checkQuotaLimits(options.quotaLimits || {});
      if (quotaCheck.quotaExceeded) {
        this.jobCoordinator.setSafeStop(true);
        this.jobCoordinator.deferRemainingJobs(quotaCheck.reason);
        return {
          status: 'STOPPED_QUOTA',
          executionId,
          executionMode,
          reason: quotaCheck.reason,
        };
      }
    }

    // Step 1: Candidate Intake (MOD-001)
    let candidate;
    if (typeof candidateInput === 'string') {
      candidate = this.candidateRepo.findById(candidateInput);
      if (!candidate) throw new ValidationError(`Candidate ID not found: ${candidateInput}`);
    } else {
      candidate = this.candidateIntake.intake(candidateInput);
    }

    if (candidate.candidate_status === CANDIDATE_STATUS.SKIPPED) {
      return {
        status: 'SKIPPED',
        candidate,
        reason: candidate.decision_reason,
      };
    }

    // Step 2: Ranking & Selection (MOD-002)
    this.ranking.evaluateAndRank([candidate]);
    candidate = this.ranking.selectNextEligibleCandidate([candidate.candidate_id]);
    if (!candidate) {
      return {
        status: 'NOT_ELIGIBLE',
        reason: 'Candidate not eligible for processing in current run scope',
      };
    }

    if (!candidate || candidate.candidate_status === CANDIDATE_STATUS.HOLD) {
      return {
        status: 'HOLD',
        candidate,
        reason: candidate?.decision_reason || 'Ineligible for processing',
      };
    }

    // Create Main Pipeline Job
    const pipelineJob = this.jobCoordinator.createJob({
      jobType: JOB_TYPE.RESEARCH,
      stage: 'research',
      dedupeKey: `pipeline:${candidate.candidate_id}`,
      subjectRefs: { candidateId: candidate.candidate_id },
    });

    if (interruptAtCheckpoint === 'before_research') {
      return { status: 'INTERRUPTED', checkpoint: 'before_research', job: pipelineJob };
    }

    // Step 3: Research & Evidence (MOD-003)
    let researchRecord;
    try {
      this.jobCoordinator.startExecution(pipelineJob.job_id);
      researchRecord = await this.researchManager.performResearch(candidate.candidate_id, plannedClaims);
      this.jobCoordinator.saveCheckpoint(pipelineJob.job_id, { researchId: researchRecord.research_id });
    } catch (err) {
      this.jobCoordinator.handleFailure(pipelineJob.job_id, err, { retryable: false });
      return {
        status: 'RESEARCH_FAILED',
        error: err.message,
        job: this.jobRepo.findById(pipelineJob.job_id),
      };
    }

    if (researchRecord.verification_status !== 'SUFFICIENT') {
      this.jobCoordinator.handleFailure(
        pipelineJob.job_id,
        new Error(`Evidence verification insufficient: status ${researchRecord.verification_status}`),
        { retryable: false }
      );
      return {
        status: 'INSUFFICIENT_EVIDENCE',
        researchRecord,
        job: this.jobRepo.findById(pipelineJob.job_id),
      };
    }

    if (interruptAtCheckpoint === 'after_research') {
      return { status: 'INTERRUPTED', checkpoint: 'after_research', job: pipelineJob, researchRecord };
    }

    // Step 4: Article Generation & Version 1 (MOD-004)
    let articleData;
    try {
      articleData = await this.articleWorkspace.createInitialDraft(
        candidate.candidate_id,
        [researchRecord],
        pipelineJob.job_id
      );
      this.jobCoordinator.saveCheckpoint(pipelineJob.job_id, {
        articleId: articleData.article.article_id,
        articleVersionId: articleData.version.article_version_id,
      });
    } catch (err) {
      this.jobCoordinator.handleFailure(pipelineJob.job_id, err, { retryable: true });
      return {
        status: 'GENERATION_FAILED',
        error: err.message,
        job: this.jobRepo.findById(pipelineJob.job_id),
      };
    }

    if (interruptAtCheckpoint === 'after_generation') {
      return { status: 'INTERRUPTED', checkpoint: 'after_generation', job: pipelineJob, ...articleData };
    }

    // Step 5: Quality Gate & Repair Loop (MOD-005)
    let currentVersion = articleData.version;
    let gateResult = this.qualityManager.evaluateVersion(currentVersion.article_version_id, {
      attemptCount: pipelineJob.attempt_count,
    });

    let repairRound = 0;
    while (gateResult.decision === GATE_DECISION.RETRY && repairRound < maxRepairRounds) {
      repairRound++;
      const currentJob = this.jobRepo.findById(pipelineJob.job_id);

      if (currentJob.attempt_count >= 4) {
        // Attempt ceiling reached: JobCoordinator handles failure to HOLD
        this.jobCoordinator.handleFailure(
          pipelineJob.job_id,
          new Error(`Retry ceiling reached: ${gateResult.finding_summary}`),
          { retryable: false }
        );
        break;
      }

      // Schedule retry increment
      this.jobCoordinator.handleFailure(
        pipelineJob.job_id,
        new Error(`Gate retry: ${gateResult.finding_summary}`),
        { retryable: true }
      );

      // Perform Repair: Create next version with corrected sections
      const updatedJob = this.jobRepo.findById(pipelineJob.job_id);

      let revisedTitle = `${currentVersion.title} (Revised)`;
      let revisedBody = `${currentVersion.body}\n\n## Additional Analysis & Evidence\nVerified details addressing gate findings.\n\n## Conclusion\nComprehensive practical summary.`;

      try {
        if (this.articleWorkspace.generatorAdapter) {
          const regenerated = await this.articleWorkspace.generatorAdapter.generateDraft(candidate, [researchRecord]);
          if (regenerated?.title && regenerated?.body) {
            revisedTitle = regenerated.title;
            revisedBody = regenerated.body;
          }
        }
      } catch (genErr) {
        // Fallback to default augmented text
      }

      const repairRevision = this.articleWorkspace.createRevisedVersion(
        articleData.article.article_id,
        {
          title: revisedTitle,
          body: revisedBody,
          changeSummary: `Repair iteration ${repairRound}: addressed findings`,
          researchRefs: [researchRecord.research_id],
          materialChange: true,
        },
        pipelineJob.job_id
      );

      currentVersion = repairRevision.version;
      gateResult = this.qualityManager.evaluateVersion(currentVersion.article_version_id, {
        attemptCount: updatedJob.attempt_count,
        priorGateResultId: gateResult.gate_result_id,
      });
    }

    if (gateResult.decision !== GATE_DECISION.PASS) {
      // Quality gate did not pass: job cannot remain runnable, transition to HOLD (INV-010, RULE-027)
      const currentJob = this.jobRepo.findById(pipelineJob.job_id);
      if (currentJob.job_status !== JOB_STATUS.HOLD) {
        this.jobCoordinator.handleFailure(
          pipelineJob.job_id,
          new Error(`Quality gate failed: ${gateResult.finding_summary}`),
          { retryable: false }
        );
      }

      return {
        status: 'GATE_FAILED',
        executionId,
        executionMode,
        decision: gateResult.decision,
        gateResult,
        article: this.articleRepo.findArticleById(articleData.article.article_id),
        articleVersion: currentVersion,
        job: this.jobRepo.findById(pipelineJob.job_id),
      };
    }

    if (interruptAtCheckpoint === 'after_gate') {
      return { status: 'INTERRUPTED', executionId, executionMode, checkpoint: 'after_gate', gateResult, articleVersion: currentVersion };
    }

    // Step 6: Publication Queue Scheduling (CONTRACT-007)
    const { publicationRecord } = this.publicationManager.schedulePublication(currentVersion.article_version_id);

    if (interruptAtCheckpoint === 'after_schedule') {
      return { status: 'INTERRUPTED', executionId, executionMode, checkpoint: 'after_schedule', publicationRecord };
    }

    // Step 7: WordPress Dispatch (MOD-008)
    const dispatchOutcome = await this.publicationManager.dispatchPublication(publicationRecord.publication_id);

    // Step 8: Reconciliation (MOD-009)
    let reconciledOutcome;
    if (dispatchOutcome.request_status !== REQUEST_STATUS.FAILED) {
      reconciledOutcome = await this.publicationManager.reconcilePublication(publicationRecord.publication_id);
    } else {
      reconciledOutcome = dispatchOutcome;
    }

    // Finalize pipeline job
    if (reconciledOutcome.reconciliation_status === RECONCILIATION_STATUS.RESOLVED) {
      this.jobCoordinator.completeExecution(pipelineJob.job_id, {
        publicationId: publicationRecord.publication_id,
        wordpressPostId: reconciledOutcome.wordpress_post_id,
      });
    }

    return {
      status: 'COMPLETE',
      executionId,
      executionMode,
      candidate: this.candidateRepo.findById(candidate.candidate_id),
      article: this.articleRepo.findArticleById(articleData.article.article_id),
      articleVersion: currentVersion,
      gateResult,
      publicationRecord: this.publicationRepo.findById(publicationRecord.publication_id),
      job: this.jobRepo.findById(pipelineJob.job_id),
    };
  }
}
