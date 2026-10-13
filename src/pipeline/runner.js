/**
 * End-to-End Pipeline Orchestration Runner
 * Executes candidate discovery -> ranking/selection -> research -> article generation ->
 * quality gate -> repair/retry or HOLD -> publication queue -> dispatch -> reconciliation
 */

import { generateId } from '../core/utils.js';
import { JOB_TYPE } from '../core/constants.js';
import {
  executeCandidateStage,
  executeResearchStage,
  executeArticleStage,
  executeQualityStage,
  executePublicationStage,
} from './stages/index.js';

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

    // Stage 1 & 2: Candidate Intake, Ranking & Scoped Selection
    const candidateStageResult = executeCandidateStage({
      candidateInput,
      candidateRepo: this.candidateRepo,
      candidateIntake: this.candidateIntake,
      ranking: this.ranking,
    });

    if (!candidateStageResult.success) {
      return {
        status: candidateStageResult.status,
        ...(candidateStageResult.candidate ? { candidate: candidateStageResult.candidate } : {}),
        reason: candidateStageResult.reason,
      };
    }

    const candidate = candidateStageResult.candidate;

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

    // Stage 3: Research & Evidence
    const researchStageResult = await executeResearchStage({
      candidate,
      plannedClaims,
      pipelineJob,
      researchManager: this.researchManager,
      jobCoordinator: this.jobCoordinator,
      jobRepo: this.jobRepo,
    });

    if (!researchStageResult.success) {
      return {
        status: researchStageResult.status,
        ...(researchStageResult.error ? { error: researchStageResult.error } : {}),
        ...(researchStageResult.researchRecord ? { researchRecord: researchStageResult.researchRecord } : {}),
        job: researchStageResult.job,
      };
    }

    const researchRecord = researchStageResult.researchRecord;

    if (interruptAtCheckpoint === 'after_research') {
      return { status: 'INTERRUPTED', checkpoint: 'after_research', job: pipelineJob, researchRecord };
    }

    // Stage 4: Article Generation & Initial Draft
    const articleStageResult = await executeArticleStage({
      candidate,
      researchRecord,
      pipelineJob,
      articleWorkspace: this.articleWorkspace,
      jobCoordinator: this.jobCoordinator,
      jobRepo: this.jobRepo,
    });

    if (!articleStageResult.success) {
      return {
        status: articleStageResult.status,
        error: articleStageResult.error,
        job: articleStageResult.job,
      };
    }

    const articleData = articleStageResult.articleData;

    if (interruptAtCheckpoint === 'after_generation') {
      return { status: 'INTERRUPTED', checkpoint: 'after_generation', job: pipelineJob, ...articleData };
    }

    // Stage 5: Quality Gate & Bounded Repair Loop
    const qualityStageResult = await executeQualityStage({
      articleData,
      candidate,
      researchRecord,
      pipelineJob,
      maxRepairRounds,
      qualityManager: this.qualityManager,
      articleWorkspace: this.articleWorkspace,
      jobCoordinator: this.jobCoordinator,
      jobRepo: this.jobRepo,
      articleRepo: this.articleRepo,
      executionId,
      executionMode,
    });

    if (!qualityStageResult.success) {
      return {
        status: qualityStageResult.status,
        executionId: qualityStageResult.executionId,
        executionMode: qualityStageResult.executionMode,
        decision: qualityStageResult.decision,
        gateResult: qualityStageResult.gateResult,
        article: qualityStageResult.article,
        articleVersion: qualityStageResult.articleVersion,
        job: qualityStageResult.job,
      };
    }

    const { gateResult, currentVersion } = qualityStageResult;

    if (interruptAtCheckpoint === 'after_gate') {
      return {
        status: 'INTERRUPTED',
        executionId,
        executionMode,
        checkpoint: 'after_gate',
        gateResult,
        articleVersion: currentVersion,
      };
    }

    if (interruptAtCheckpoint === 'after_schedule') {
      const { publicationRecord } = this.publicationManager.schedulePublication(currentVersion.article_version_id);
      return {
        status: 'INTERRUPTED',
        executionId,
        executionMode,
        checkpoint: 'after_schedule',
        publicationRecord,
      };
    }

    // Stage 6, 7 & 8: Publication Scheduling, Dispatch & Reconciliation
    const publicationStageResult = await executePublicationStage({
      currentVersion,
      pipelineJob,
      publicationManager: this.publicationManager,
      jobCoordinator: this.jobCoordinator,
      publicationOptions: options.publicationOptions || {},
    });

    const { publicationRecord } = publicationStageResult;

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
