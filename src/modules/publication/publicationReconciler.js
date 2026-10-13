/**
 * Publication Reconciler
 * Queries remote WordPress state, evaluates evidence, and reconciles publication status
 * References: CONTRACT-009, RULE-035, RULE-036, INV-005, INV-012, Prioritas 0
 */

import { generateId } from '../../core/utils.js';
import { ValidationError } from '../../core/errors.js';
import {
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
} from '../../core/constants.js';

export function mapWordPressStatus(status) {
  if (!status) return WORDPRESS_STATUS.UNKNOWN;
  const s = String(status).toUpperCase();
  if (s === 'PUBLISH' || s === 'PUBLISHED') return WORDPRESS_STATUS.PUBLISHED;
  if (s === 'DRAFT') return WORDPRESS_STATUS.DRAFT;
  if (s === 'FUTURE' || s === 'SCHEDULED') return WORDPRESS_STATUS.SCHEDULED;
  if (s === 'NOT_FOUND') return WORDPRESS_STATUS.NOT_FOUND;
  if (Object.values(WORDPRESS_STATUS).includes(s)) return s;
  return WORDPRESS_STATUS.OTHER;
}

export class PublicationReconciler {
  constructor({ publicationRepo, articleRepo, jobCoordinator, wpAdapter, eventRepo }) {
    this.publicationRepo = publicationRepo;
    this.articleRepo = articleRepo;
    this.jobCoordinator = jobCoordinator;
    this.wpAdapter = wpAdapter;
    this.eventRepo = eventRepo;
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
    const targetStatus = pub.response_summary?.targetStatus;

    if (remotePost && targetStatus && targetStatus !== remotePost.status) {
      // Conflict between local expectation and remote status (RULE-036)
      const mappedStatus = mapWordPressStatus(remotePost.status);
      this.publicationRepo.recordResponse(publicationId, {
        requestStatus: pub.request_status,
        wordpressStatus: mappedStatus,
        reconciliation_status: RECONCILIATION_STATUS.UNRESOLVED,
        error: { message: `Remote status conflict: expected ${targetStatus}, observed ${remotePost.status}` },
      });

      this.jobCoordinator.handleFailure(
        pub.job_id,
        new Error(`Conflict: remote post observed in status ${remotePost.status}, expected ${targetStatus}`),
        { retryable: false }
      );

      return this.publicationRepo.findById(publicationId);
    }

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

    if (remotePost && remotePost.status === 'future') {
      // Independent external scheduled confirmation obtained (CONTRACT-007, RULE-035)
      const confirmed = this.publicationRepo.confirmScheduledPublication(publicationId, remotePost.id);
      this.jobCoordinator.completeExecution(pub.job_id, {
        wordpressPostId: remotePost.id,
        reconciled: true,
        scheduled: true,
      });

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'PUBLICATION_SCHEDULED_CONFIRMED',
          stage: 'reconciliation',
          outcome: 'RESOLVED',
          related_refs: { publicationId, wordpressPostId: remotePost.id, jobId: pub.job_id },
          safe_details: { postTitle: remotePost.title, confirmedAt: confirmed.confirmed_at, scheduledStatus: 'future' },
        });
      }

      return confirmed;
    }

    if (remotePost && remotePost.status === 'draft') {
      // Independent external draft confirmation obtained! (INV-012, RULE-035)
      const confirmed = this.publicationRepo.confirmDraftPublication(publicationId, remotePost.id);
      this.jobCoordinator.completeExecution(pub.job_id, {
        wordpressPostId: remotePost.id,
        reconciled: true,
        draft: true,
      });

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'PUBLICATION_DRAFT_CONFIRMED',
          stage: 'reconciliation',
          outcome: 'RESOLVED',
          related_refs: { publicationId, wordpressPostId: remotePost.id, jobId: pub.job_id },
          safe_details: { postTitle: remotePost.title, confirmedAt: confirmed.confirmed_at, status: 'draft' },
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
