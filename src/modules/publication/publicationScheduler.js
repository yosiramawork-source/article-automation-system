/**
 * Publication Scheduler
 * Responsible for verifying preconditions (PASS gate, editorial status) and creating publication jobs and records
 * References: CONTRACT-007, RULE-033, INV-004, INV-008
 */

import { generateId } from '../../core/utils.js';
import { ValidationError } from '../../core/errors.js';
import {
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
  EDITORIAL_STATUS,
  GATE_DECISION,
  JOB_TYPE,
} from '../../core/constants.js';

export class PublicationScheduler {
  constructor({ publicationRepo, articleRepo, gateRepo, jobCoordinator, eventRepo }) {
    this.publicationRepo = publicationRepo;
    this.articleRepo = articleRepo;
    this.gateRepo = gateRepo;
    this.jobCoordinator = jobCoordinator;
    this.eventRepo = eventRepo;
  }

  schedulePublication(articleVersionId, targetSiteRef = 'wordpress_test_site') {
    const version = this.articleRepo.findVersionById(articleVersionId);
    if (!version) {
      throw new ValidationError(`Article version not found: ${articleVersionId}`);
    }

    const article = this.articleRepo.findArticleById(version.article_id);
    if (!article) {
      throw new ValidationError(`Article not found: ${version.article_id}`);
    }

    // INV-008 & RULE-033: Exact version MUST have a current PASS gate result
    const latestGate = this.gateRepo.findLatestByVersionId(articleVersionId);
    if (!latestGate || latestGate.decision !== GATE_DECISION.PASS) {
      throw new ValidationError(
        `INV-008 Violation: Cannot schedule publication without current PASS gate result for version ${articleVersionId}`
      );
    }

    if (article.editorial_status !== EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION) {
      throw new ValidationError(
        `Article editorial status is ${article.editorial_status}, must be APPROVED_FOR_PUBLICATION`
      );
    }

    const operationKey = `op:publish:${version.article_version_id}`;

    // Check if publication record already exists for this operationKey (INV-004)
    let publicationRecord = this.publicationRepo.findByOperationKey(operationKey);
    if (publicationRecord) {
      return { publicationRecord, alreadyScheduled: true };
    }

    // Create publication job
    const job = this.jobCoordinator.createJob({
      jobType: JOB_TYPE.PUBLICATION,
      stage: 'publication_dispatch',
      dedupeKey: `publish:${version.article_version_id}`,
      subjectRefs: {
        articleId: article.article_id,
        articleVersionId: version.article_version_id,
      },
    });

    // Create publication record
    publicationRecord = this.publicationRepo.create({
      publication_id: generateId('pub'),
      article_version_id: version.article_version_id,
      job_id: job.job_id,
      target_site_ref: targetSiteRef,
      operation_key: operationKey,
      request_status: REQUEST_STATUS.NOT_STARTED,
      wordpress_status: WORDPRESS_STATUS.UNKNOWN,
      reconciliation_status: RECONCILIATION_STATUS.NOT_REQUIRED,
    });

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'PUBLICATION_SCHEDULED',
        stage: 'scheduling',
        outcome: 'SCHEDULED',
        related_refs: {
          articleId: article.article_id,
          articleVersionId: version.article_version_id,
          publicationId: publicationRecord.publication_id,
          jobId: job.job_id,
        },
        safe_details: { operationKey, targetSiteRef },
      });
    }

    return { publicationRecord, job, alreadyScheduled: false };
  }
}
