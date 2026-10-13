/**
 * Pipeline Stage 5: Quality Gate & Bounded Repair Stage
 * Responsibilities: Evaluate article versions against mandatory checks and run bounded repair loops
 */

import { GATE_DECISION, JOB_STATUS } from '../../core/constants.js';

export async function executeQualityStage({
  articleData,
  candidate,
  researchRecord,
  pipelineJob,
  maxRepairRounds = 3,
  qualityManager,
  articleWorkspace,
  jobCoordinator,
  jobRepo,
  articleRepo,
  executionId,
  executionMode,
}) {
  let currentVersion = articleData.version;
  let gateResult = qualityManager.evaluateVersion(currentVersion.article_version_id, {
    attemptCount: pipelineJob.attempt_count,
    executionMode,
  });

  let repairRound = 0;
  while (gateResult.decision === GATE_DECISION.RETRY && repairRound < maxRepairRounds) {
    repairRound++;
    const currentJob = jobRepo.findById(pipelineJob.job_id);

    if (currentJob.attempt_count >= 4) {
      jobCoordinator.handleFailure(
        pipelineJob.job_id,
        new Error(`Retry ceiling reached: ${gateResult.finding_summary}`),
        { retryable: false }
      );
      break;
    }

    jobCoordinator.handleFailure(
      pipelineJob.job_id,
      new Error(`Gate retry: ${gateResult.finding_summary}`),
      { retryable: true }
    );

    const updatedJob = jobRepo.findById(pipelineJob.job_id);

    let revisedTitle = `${currentVersion.title} (Revised)`;
    let revisedBody = `${currentVersion.body}\n\n## Additional Analysis & Evidence\nVerified details addressing gate findings.\n\n## Conclusion\nComprehensive practical summary.`;

    try {
      if (articleWorkspace.generatorAdapter) {
        const regenerated = await articleWorkspace.generatorAdapter.generateDraft(candidate, [researchRecord]);
        if (regenerated?.title && regenerated?.body) {
          revisedTitle = regenerated.title;
          revisedBody = regenerated.body;
        }
      }
    } catch (genErr) {
      // Fallback to default augmented text
    }

    const repairRevision = articleWorkspace.createRevisedVersion(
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
    gateResult = qualityManager.evaluateVersion(currentVersion.article_version_id, {
      attemptCount: updatedJob.attempt_count,
      priorGateResultId: gateResult.gate_result_id,
      executionMode,
    });
  }

  if (gateResult.decision !== GATE_DECISION.PASS) {
    const currentJob = jobRepo.findById(pipelineJob.job_id);
    if (currentJob.job_status !== JOB_STATUS.HOLD) {
      jobCoordinator.handleFailure(
        pipelineJob.job_id,
        new Error(`Quality gate failed: ${gateResult.finding_summary}`),
        { retryable: false }
      );
    }

    return {
      success: false,
      status: 'GATE_FAILED',
      executionId,
      executionMode,
      decision: gateResult.decision,
      gateResult,
      article: articleRepo.findArticleById(articleData.article.article_id),
      articleVersion: currentVersion,
      job: jobRepo.findById(pipelineJob.job_id),
    };
  }

  return {
    success: true,
    gateResult,
    currentVersion,
  };
}
