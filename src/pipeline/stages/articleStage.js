/**
 * Pipeline Stage 4: Article Generation Stage
 * Responsibilities: Generate initial article draft with research references, fingerprint, and checkpoint
 */

export async function executeArticleStage({
  candidate,
  researchRecord,
  pipelineJob,
  articleWorkspace,
  jobCoordinator,
  jobRepo,
}) {
  let articleData;
  try {
    articleData = await articleWorkspace.createInitialDraft(
      candidate.candidate_id,
      [researchRecord],
      pipelineJob.job_id
    );
    jobCoordinator.saveCheckpoint(pipelineJob.job_id, {
      articleId: articleData.article.article_id,
      articleVersionId: articleData.version.article_version_id,
    });
    return {
      success: true,
      articleData,
    };
  } catch (err) {
    jobCoordinator.handleFailure(pipelineJob.job_id, err, { retryable: true });
    return {
      success: false,
      status: 'GENERATION_FAILED',
      error: err.message,
      job: jobRepo.findById(pipelineJob.job_id),
    };
  }
}
