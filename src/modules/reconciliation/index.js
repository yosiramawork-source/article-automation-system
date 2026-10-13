/**
 * MOD-008 & MOD-009: WordPress Dispatch & Reconciliation Manager
 * References: CONTRACT-007, CONTRACT-008, CONTRACT-009, RULE-033 to RULE-036, INV-004, INV-005, INV-008, INV-012
 */

import { generateId } from '../../core/utils.js';
import { PublicationError, ValidationError, TimeoutError } from '../../core/errors.js';
import {
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
  EDITORIAL_STATUS,
  GATE_DECISION,
  JOB_TYPE,
  JOB_STATUS,
} from '../../core/constants.js';

function mapWordPressStatus(status) {
  if (!status) return WORDPRESS_STATUS.UNKNOWN;
  const s = String(status).toUpperCase();
  if (s === 'PUBLISH' || s === 'PUBLISHED') return WORDPRESS_STATUS.PUBLISHED;
  if (s === 'DRAFT') return WORDPRESS_STATUS.DRAFT;
  if (s === 'FUTURE' || s === 'SCHEDULED') return WORDPRESS_STATUS.SCHEDULED;
  if (s === 'NOT_FOUND') return WORDPRESS_STATUS.NOT_FOUND;
  if (Object.values(WORDPRESS_STATUS).includes(s)) return s;
  return WORDPRESS_STATUS.OTHER;
}

export class PublicationManager {
  constructor({ publicationRepo, articleRepo, gateRepo, jobRepo, eventRepo, wpAdapter, jobCoordinator }) {
    this.publicationRepo = publicationRepo;
    this.articleRepo = articleRepo;
    this.gateRepo = gateRepo;
    this.jobRepo = jobRepo;
    this.eventRepo = eventRepo;
    this.wpAdapter = wpAdapter;
    this.jobCoordinator = jobCoordinator;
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

  async dispatchPublication(publicationId) {
    const pub = this.publicationRepo.findById(publicationId);
    if (!pub) {
      throw new ValidationError(`Publication record not found: ${publicationId}`);
    }

    // RULE-036 & RULE-028: If prior request status was UNKNOWN or reconciliation is PENDING,
    // blind resend is strictly prohibited! Must reconcile first!
    if (pub.request_status === REQUEST_STATUS.UNKNOWN || pub.reconciliation_status === RECONCILIATION_STATUS.PENDING) {
      throw new PublicationError(
        'RULE-036 Violation: Publication status is UNKNOWN / reconciliation PENDING. Must reconcile before redispatching!',
        { publicationId }
      );
    }

    const version = this.articleRepo.findVersionById(pub.article_version_id);
    if (!version) {
      throw new ValidationError(`Article version not found: ${pub.article_version_id}`);
    }

    // Verify version is still current and passed (INV-008)
    const latestGate = this.gateRepo.findLatestByVersionId(pub.article_version_id);
    if (!latestGate || latestGate.decision !== GATE_DECISION.PASS) {
      throw new PublicationError('Gate result no longer valid for this version');
    }

    // Step 1: Pre-record dispatch intent (RULE-034)
    this.publicationRepo.updateDispatchIntent(publicationId);

    // Step 2: Dispatch request to WordPress
    try {
      const response = await this.wpAdapter.createPost({
        operationKey: pub.operation_key,
        title: version.title,
        content: version.body,
        slug: version.slug,
        status: 'publish',
      });

      // Transport success recorded, but NOT automatically confirmed! (INV-012, RULE-035)
      const updated = this.publicationRepo.recordResponse(publicationId, {
        requestStatus: REQUEST_STATUS.RESPONSE_RECORDED,
        wordpressStatus: WORDPRESS_STATUS.UNKNOWN, // Observed status remains UNKNOWN until independent query/reconciliation!
        reconciliation_status: RECONCILIATION_STATUS.PENDING,
        wordpressPostId: response.id,
        responseSummary: { statusCode: 200, id: response.id },
      });

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'PUBLICATION_RESPONSE_RECORDED',
          stage: 'publication_dispatch',
          outcome: 'RESPONSE_RECORDED',
          related_refs: { publicationId, wordpressPostId: response.id },
          safe_details: { unconfirmed: true, note: 'Transport success recorded; awaiting reconciliation confirmation' },
        });
      }

      return updated;
    } catch (err) {
      if (err instanceof TimeoutError) {
        // Request may have reached WordPress; state is UNKNOWN, reconciliation is PENDING (RULE-036)
        const updated = this.publicationRepo.recordResponse(publicationId, {
          requestStatus: REQUEST_STATUS.UNKNOWN,
          wordpressStatus: WORDPRESS_STATUS.UNKNOWN,
          reconciliation_status: RECONCILIATION_STATUS.PENDING,
          error: { message: err.message, classification: 'TIMEOUT_ERROR' },
        });

        if (this.eventRepo) {
          this.eventRepo.logEvent({
            event_id: generateId('ev'),
            severity: 'WARN',
            event_type: 'PUBLICATION_TIMEOUT',
            stage: 'publication_dispatch',
            outcome: 'UNKNOWN',
            related_refs: { publicationId },
            safe_details: { error: err.message, note: 'Outcome unknown; reconciliation required before resend' },
          });
        }

        return updated;
      }

      // Explicit rejection or error
      const updated = this.publicationRepo.recordResponse(publicationId, {
        requestStatus: REQUEST_STATUS.FAILED,
        wordpressStatus: WORDPRESS_STATUS.ERROR,
        reconciliation_status: RECONCILIATION_STATUS.NOT_REQUIRED,
        error: { message: err.message, classification: err.classification || 'PUBLICATION_ERROR' },
      });

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'ERROR',
          event_type: 'PUBLICATION_REJECTED',
          stage: 'publication_dispatch',
          outcome: 'FAILED',
          related_refs: { publicationId },
          safe_details: { error: err.message },
        });
      }

      return updated;
    }
  }

  async reconcilePublication(publicationId) {
    const pub = this.publicationRepo.findById(publicationId);
    if (!pub) {
      throw new ValidationError(`Publication record not found: ${publicationId}`);
    }

    let queryEvidence;
    try {
      const version = this.articleRepo.findVersionById(pub.article_version_id);
      const slug = version?.slug || null;

      if (typeof this.wpAdapter.queryPostEvidence === 'function') {
        queryEvidence = await this.wpAdapter.queryPostEvidence({
          operationKey: pub.operation_key,
          slug,
          postId: pub.wordpress_post_id,
        });
      } else {
        // Fallback for older adapters: query by operationKey or slug
        let post = await this.wpAdapter.queryPostByOperationKey(pub.operation_key);
        if (!post && slug) {
          post = await this.wpAdapter.queryPostBySlug(slug);
        }
        queryEvidence = {
          post,
          conclusive: Boolean(post),
          correlationKind: post ? 'OPERATION_KEY' : 'NONE',
          stale: false,
          reason: post ? 'Post found' : 'Not found (inconclusive query)',
        };
      }
    } catch (err) {
      // WordPress query capability failed or unavailable (INV-005, INV-012)
      this.publicationRepo.recordResponse(publicationId, {
        requestStatus: pub.request_status,
        wordpressStatus: WORDPRESS_STATUS.UNKNOWN,
        reconciliation_status: RECONCILIATION_STATUS.UNRESOLVED,
        error: { message: `Query capability failed: ${err.message}` },
      });

      this.jobCoordinator.handleFailure(pub.job_id, err, { retryable: false }); // moves job to HOLD

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'ERROR',
          event_type: 'RECONCILIATION_UNRESOLVED',
          stage: 'reconciliation',
          outcome: 'UNRESOLVED',
          related_refs: { publicationId, jobId: pub.job_id },
          safe_details: { error: err.message },
        });
      }

      return this.publicationRepo.findById(publicationId);
    }

    const remotePost = queryEvidence?.post || null;

    // Reject stale remote data
    if (queryEvidence?.stale) {
      this.publicationRepo.recordResponse(publicationId, {
        requestStatus: pub.request_status,
        wordpressStatus: WORDPRESS_STATUS.UNKNOWN,
        reconciliation_status: RECONCILIATION_STATUS.UNRESOLVED,
        error: { message: `Stale remote data observed: ${queryEvidence.reason}` },
      });
      this.jobCoordinator.handleFailure(
        pub.job_id,
        new Error(`Stale remote data: ${queryEvidence.reason}`),
        { retryable: false }
      );
      return this.publicationRepo.findById(publicationId);
    }

    // Evaluate reconciliation findings
    if (remotePost && remotePost.status === 'publish') {
      // Independent external confirmation obtained! (INV-012, RULE-035)
      const confirmed = this.publicationRepo.confirmPublication(publicationId, remotePost.id);
      this.jobCoordinator.completeExecution(pub.job_id, {
        wordpressPostId: remotePost.id,
        reconciled: true,
      });

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'PUBLICATION_CONFIRMED',
          stage: 'reconciliation',
          outcome: 'RESOLVED',
          related_refs: { publicationId, wordpressPostId: remotePost.id, jobId: pub.job_id },
          safe_details: { postTitle: remotePost.title, confirmedAt: confirmed.confirmed_at },
        });
      }

      return confirmed;
    }

    if (!remotePost) {
      // Remote post was not found in query
      if (pub.request_status === REQUEST_STATUS.UNKNOWN) {
        if (queryEvidence?.conclusive === true) {
          // Authoritatively proven that post was NOT created remotely
          this.publicationRepo.recordResponse(publicationId, {
            requestStatus: REQUEST_STATUS.NOT_STARTED,
            wordpressStatus: WORDPRESS_STATUS.NOT_FOUND,
            reconciliation_status: RECONCILIATION_STATUS.RESOLVED,
          });

          if (this.eventRepo) {
            this.eventRepo.logEvent({
              event_id: generateId('ev'),
              severity: 'INFO',
              event_type: 'RECONCILIATION_ABSENCE_CONFIRMED',
              stage: 'reconciliation',
              outcome: 'SAFE_FOR_RESEND',
              related_refs: { publicationId },
              safe_details: { note: 'Confirmed remote post does not exist via certified audit; safe to retry dispatch' },
            });
          }

          return this.publicationRepo.findById(publicationId);
        } else {
          // Inconclusive! Cannot prove absence of remote post. Retain UNKNOWN / UNRESOLVED and move to HOLD.
          this.publicationRepo.recordResponse(publicationId, {
            requestStatus: REQUEST_STATUS.UNKNOWN,
            wordpressStatus: WORDPRESS_STATUS.UNKNOWN,
            reconciliation_status: RECONCILIATION_STATUS.UNRESOLVED,
            error: { message: `Inconclusive query: cannot prove absence of remote post (${queryEvidence?.reason || 'unsupported correlation'})` },
          });

          this.jobCoordinator.handleFailure(
            pub.job_id,
            new Error(`Inconclusive remote state: ${queryEvidence?.reason || 'cannot verify absence'}`),
            { retryable: false }
          );

          if (this.eventRepo) {
            this.eventRepo.logEvent({
              event_id: generateId('ev'),
              severity: 'WARN',
              event_type: 'RECONCILIATION_INCONCLUSIVE',
              stage: 'reconciliation',
              outcome: 'UNRESOLVED',
              related_refs: { publicationId, jobId: pub.job_id },
              safe_details: { reason: queryEvidence?.reason },
            });
          }

          return this.publicationRepo.findById(publicationId);
        }
      }
    }

    // Remote post has status other than publish or conflict
    const mappedStatus = remotePost ? mapWordPressStatus(remotePost.status) : WORDPRESS_STATUS.NOT_FOUND;
    this.publicationRepo.recordResponse(publicationId, {
      requestStatus: pub.request_status,
      wordpressStatus: mappedStatus,
      reconciliation_status: RECONCILIATION_STATUS.UNRESOLVED,
      error: { message: `Remote status conflict: observed ${remotePost?.status}` },
    });

    this.jobCoordinator.handleFailure(
      pub.job_id,
      new Error(`Conflict: remote post observed in status ${remotePost?.status}`),
      { retryable: false }
    );

    return this.publicationRepo.findById(publicationId);
  }
}
