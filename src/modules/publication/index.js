/**
 * MOD-008 & MOD-009: WordPress Dispatch & Reconciliation Manager Facade
 * References: CONTRACT-007, CONTRACT-008, CONTRACT-009, RULE-033 to RULE-036, INV-004, INV-005, INV-008, INV-012
 */

import { PublicationScheduler } from './publicationScheduler.js';
import { PublicationDispatcher } from './publicationDispatcher.js';
import { PublicationReconciler, mapWordPressStatus } from './publicationReconciler.js';

export { PublicationScheduler, PublicationDispatcher, PublicationReconciler, mapWordPressStatus };

export class PublicationManager {
  constructor({ publicationRepo, articleRepo, gateRepo, jobRepo, eventRepo, wpAdapter, jobCoordinator, defaultStatus = 'draft' }) {
    this.publicationRepo = publicationRepo;
    this.articleRepo = articleRepo;
    this.gateRepo = gateRepo;
    this.jobRepo = jobRepo;
    this.eventRepo = eventRepo;
    this.wpAdapter = wpAdapter;
    this.jobCoordinator = jobCoordinator;

    this.scheduler = new PublicationScheduler({
      publicationRepo: this.publicationRepo,
      articleRepo: this.articleRepo,
      gateRepo: this.gateRepo,
      jobCoordinator: this.jobCoordinator,
      eventRepo: this.eventRepo,
    });

    this.dispatcher = new PublicationDispatcher({
      publicationRepo: this.publicationRepo,
      articleRepo: this.articleRepo,
      gateRepo: this.gateRepo,
      wpAdapter: this.wpAdapter,
      eventRepo: this.eventRepo,
      defaultStatus: defaultStatus || 'draft',
    });

    this.reconciler = new PublicationReconciler({
      publicationRepo: this.publicationRepo,
      articleRepo: this.articleRepo,
      jobCoordinator: this.jobCoordinator,
      wpAdapter: this.wpAdapter,
      eventRepo: this.eventRepo,
    });
  }

  schedulePublication(articleVersionId, targetSiteRef = 'wordpress_test_site') {
    return this.scheduler.schedulePublication(articleVersionId, targetSiteRef);
  }

  async dispatchPublication(publicationId, options = {}) {
    return this.dispatcher.dispatchPublication(publicationId, options);
  }

  async reconcilePublication(publicationId) {
    return this.reconciler.reconcilePublication(publicationId);
  }
}
