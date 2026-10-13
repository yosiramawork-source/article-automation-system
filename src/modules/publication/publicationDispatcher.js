/**
 * Publication Dispatcher
 * Responsible for recording dispatch intent and sending publication requests to the WordPress adapter
 * References: CONTRACT-008, RULE-034, RULE-036, INV-012
 */

import { generateId } from '../../core/utils.js';
import { PublicationError, ValidationError, TimeoutError } from '../../core/errors.js';
import {
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
  GATE_DECISION,
} from '../../core/constants.js';

export class PublicationDispatcher {
  constructor({ publicationRepo, articleRepo, gateRepo, wpAdapter, eventRepo, defaultStatus = 'draft' }) {
    this.publicationRepo = publicationRepo;
    this.articleRepo = articleRepo;
    this.gateRepo = gateRepo;
    this.wpAdapter = wpAdapter;
    this.eventRepo = eventRepo;
    this.defaultStatus = defaultStatus || 'draft';
  }

  async dispatchPublication(publicationId, options = {}) {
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
      const targetStatus = options.status || this.defaultStatus || 'draft';
      const response = await this.wpAdapter.createPost({
        operationKey: pub.operation_key,
        title: version.title,
        content: version.body,
        slug: version.slug,
        status: targetStatus,
        date: options.date || options.scheduledDate || null,
      });

      // Transport success recorded, but NOT automatically confirmed! (INV-012, RULE-035)
      const updated = this.publicationRepo.recordResponse(publicationId, {
        requestStatus: REQUEST_STATUS.RESPONSE_RECORDED,
        wordpressStatus: WORDPRESS_STATUS.UNKNOWN, // Observed status remains UNKNOWN until independent query/reconciliation!
        reconciliation_status: RECONCILIATION_STATUS.PENDING,
        wordpressPostId: response.id,
        responseSummary: { statusCode: 200, id: response.id, targetStatus },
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
}
