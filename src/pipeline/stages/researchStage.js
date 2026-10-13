/**
 * Pipeline Stage 3: Research & Evidence Verification Stage
 * Responsibilities: Perform evidence gathering, verify claims, record checkpoint, and validate sufficiency
 */

export async function executeResearchStage({
  candidate,
  plannedClaims,
  pipelineJob,
  researchManager,
  jobCoordinator,
  jobRepo,
}) {
  let researchRecord;
  try {
    jobCoordinator.startExecution(pipelineJob.job_id);
    researchRecord = await researchManager.performResearch(candidate.candidate_id, plannedClaims);
    jobCoordinator.saveCheckpoint(pipelineJob.job_id, { researchId: researchRecord.research_id });
  } catch (err) {
    jobCoordinator.handleFailure(pipelineJob.job_id, err, { retryable: false });
    return {
      success: false,
      status: 'RESEARCH_FAILED',
      error: err.message,
      job: jobRepo.findById(pipelineJob.job_id),
    };
  }

  if (researchRecord.verification_status !== 'SUFFICIENT') {
    jobCoordinator.handleFailure(
      pipelineJob.job_id,
      new Error(`Evidence verification insufficient: status ${researchRecord.verification_status}`),
      { retryable: false }
    );
    return {
      success: false,
      status: 'INSUFFICIENT_EVIDENCE',
      researchRecord,
      job: jobRepo.findById(pipelineJob.job_id),
    };
  }

  return {
    success: true,
    researchRecord,
  };
}
