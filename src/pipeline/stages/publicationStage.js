/**
 * Pipeline Stage 6, 7 & 8: Publication Scheduling, Dispatch & Reconciliation Stage
 * Responsibilities: Schedule publication, dispatch to WordPress adapter, reconcile external state, and finalize job
 */

import { REQUEST_STATUS, RECONCILIATION_STATUS } from '../../core/constants.js';

export async function executePublicationStage({
  currentVersion,
  pipelineJob,
  publicationManager,
  jobCoordinator,
  publicationOptions = {},
}) {
  // Step 6: Publication Scheduling
  const { publicationRecord } = publicationManager.schedulePublication(currentVersion.article_version_id);

  // Step 7: WordPress Dispatch
  const dispatchOutcome = await publicationManager.dispatchPublication(
    publicationRecord.publication_id,
    publicationOptions
  );

  // Step 8: Reconciliation
  let reconciledOutcome;
  if (dispatchOutcome.request_status !== REQUEST_STATUS.FAILED) {
    reconciledOutcome = await publicationManager.reconcilePublication(publicationRecord.publication_id);
  } else {
    reconciledOutcome = dispatchOutcome;
  }

  // Finalize pipeline job if reconciled and resolved
  if (reconciledOutcome.reconciliation_status === RECONCILIATION_STATUS.RESOLVED) {
    jobCoordinator.completeExecution(pipelineJob.job_id, {
      publicationId: publicationRecord.publication_id,
      wordpressPostId: reconciledOutcome.wordpress_post_id,
    });
  }

  return {
    publicationRecord,
    dispatchOutcome,
    reconciledOutcome,
  };
}
