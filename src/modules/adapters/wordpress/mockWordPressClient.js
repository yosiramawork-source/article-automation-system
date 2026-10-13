/**
 * Mock WordPress Client
 * Provides deterministic simulation of WordPress remote responses, network failures, and search evidence
 * References: CONTRACT-008, RULE-034, RULE-035, INV-012
 */

import { PublicationError, TimeoutError, AuthenticationError } from '../../../core/errors.js';

export class MockWordPressClient {
  constructor(options = {}) {
    this.targetSiteRef = options.targetSiteRef || 'wordpress_test_site';
    this.mockRemotePosts = new Map();
    this.simulatedError = null;
    this.conclusiveAbsenceProven = false;
  }

  setSimulatedError(errorType) {
    this.simulatedError = errorType;
  }

  clearSimulatedError() {
    this.simulatedError = null;
  }

  setConclusiveAbsence(proven = true) {
    this.conclusiveAbsenceProven = Boolean(proven);
  }

  async createPost({ operationKey, title, content, slug, status = 'publish' }) {
    if (this.simulatedError === 'TIMEOUT' || this.simulatedError === 'TIMEOUT_AFTER_SEND') {
      const postId = `mock_wp_post_${Math.floor(Math.random() * 900000 + 100000)}`;
      this.mockRemotePosts.set(operationKey, {
        id: postId,
        title,
        slug,
        status: 'publish',
        operation_key: operationKey,
      });
      throw new TimeoutError('Request timed out after dispatch to WordPress');
    }

    if (this.simulatedError === 'TIMEOUT_BEFORE_SEND') {
      throw new TimeoutError('Network connection timeout before dispatch reached WordPress server');
    }

    if (this.simulatedError === 'RESPONSE_LOST') {
      const postId = `mock_wp_post_${Math.floor(Math.random() * 900000 + 100000)}`;
      this.mockRemotePosts.set(operationKey, {
        id: postId,
        title,
        slug,
        status: 'publish',
        operation_key: operationKey,
      });
      throw new TimeoutError('Response dropped or lost after successful server creation');
    }

    if (this.simulatedError === 'REJECTION') {
      throw new PublicationError('WordPress API rejected publication: 400 Bad Request', {
        statusCode: 400,
        error: 'rest_invalid_param',
      });
    }

    if (this.simulatedError === 'AUTH_ERROR') {
      throw new AuthenticationError('WordPress application password rejected: 401 Unauthorized', {
        statusCode: 401,
      });
    }

    // Check if duplicate post already exists for this operationKey
    if (this.mockRemotePosts.has(operationKey)) {
      const existing = this.mockRemotePosts.get(operationKey);
      return {
        id: existing.id,
        title: existing.title,
        slug: existing.slug,
        status: existing.status,
        isDuplicate: true,
        environment: 'MOCK',
      };
    }

    const postId = `mock_wp_post_${Math.floor(Math.random() * 900000 + 100000)}`;
    const remotePost = {
      id: postId,
      title,
      slug,
      status: status === 'publish' ? 'publish' : 'draft',
      operation_key: operationKey,
    };
    this.mockRemotePosts.set(operationKey, remotePost);

    return {
      id: postId,
      title,
      slug,
      status: remotePost.status,
      date: new Date().toISOString(),
      environment: 'MOCK',
    };
  }

  async queryPostEvidence({ operationKey = null, slug = null, postId = null }) {
    if (this.simulatedError === 'QUERY_UNAVAILABLE') {
      throw new PublicationError('WordPress search API temporarily unavailable');
    }

    if (this.simulatedError === 'QUERY_INCONCLUSIVE') {
      return {
        post: null,
        conclusive: false,
        correlationKind: 'NONE',
        stale: false,
        reason: 'Remote search index replication lag (query is inconclusive)',
      };
    }

    if (this.simulatedError === 'CORRELATION_INADEQUATE') {
      return {
        post: null,
        conclusive: false,
        correlationKind: 'NONE',
        stale: false,
        reason: 'Remote WordPress API does not support authoritative meta/operation_key correlation',
      };
    }

    if (this.simulatedError === 'STALE_DATA') {
      return {
        post: { id: 'mock_wp_post_stale', status: 'draft', title: 'Stale Cached Post' },
        conclusive: false,
        correlationKind: 'SLUG',
        stale: true,
        reason: 'Stale cache mismatch observed from query',
      };
    }

    // Check operationKey match
    if (operationKey && this.mockRemotePosts.has(operationKey)) {
      return {
        post: this.mockRemotePosts.get(operationKey),
        conclusive: true,
        correlationKind: 'OPERATION_KEY',
        stale: false,
        reason: 'Authoritative operation_key match in mock remote store',
      };
    }

    // Check slug match
    if (slug) {
      for (const post of this.mockRemotePosts.values()) {
        if (post.slug === slug) {
          return {
            post,
            conclusive: true,
            correlationKind: 'SLUG',
            stale: false,
            reason: 'Authoritative slug match in mock remote store',
          };
        }
      }
    }

    // If not found in mock store:
    if (this.conclusiveAbsenceProven) {
      return {
        post: null,
        conclusive: true,
        correlationKind: 'OPERATION_KEY',
        stale: false,
        reason: 'Certified audit confirms no post exists in remote store',
      };
    }

    // Standard search returned null: without certified audit, absence is inconclusive!
    return {
      post: null,
      conclusive: false,
      correlationKind: 'NONE',
      stale: false,
      reason: 'Search returned no records; cannot prove remote absence conclusively without authoritative audit',
    };
  }
}
