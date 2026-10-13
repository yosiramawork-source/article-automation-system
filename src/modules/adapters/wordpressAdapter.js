/**
 * WordPress Adapter Boundary (MOD-008 Boundary)
 * Interfaces with WordPress REST API or mock fixtures
 * References: CONTRACT-008, RULE-034, RULE-035, INV-012
 */

import { PublicationError, TimeoutError, AuthenticationError } from '../../core/errors.js';

export class WordPressAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.targetSiteRef = options.targetSiteRef || 'wordpress_test_site';
    this.apiUrl = options.apiUrl || '';
    this.username = options.username || '';
    this.applicationPassword = options.applicationPassword || '';
    this.timeoutMs = Number(options.timeoutMs || 10000);

    // Mock storage for mock/test simulations
    this.mockRemotePosts = new Map(); // operationKey / slug -> remote post
    this.simulatedError = null; // Can inject 'TIMEOUT', 'TIMEOUT_AFTER_SEND', 'TIMEOUT_BEFORE_SEND', 'RESPONSE_LOST', 'REJECTION', 'AUTH_ERROR', 'QUERY_UNAVAILABLE', 'QUERY_INCONCLUSIVE', 'CORRELATION_INADEQUATE', 'STALE_DATA'
    this.conclusiveAbsenceProven = false; // When true, certified audit proves post was not created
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
    if (this.mockMode) {
      if (this.simulatedError === 'TIMEOUT' || this.simulatedError === 'TIMEOUT_AFTER_SEND') {
        // Request reached server, post created on server, but client experienced timeout/lost response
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
        // Timeout happened BEFORE reaching server. No remote post created.
        throw new TimeoutError('Network connection timeout before dispatch reached WordPress server');
      }

      if (this.simulatedError === 'RESPONSE_LOST') {
        // Remote post created on server, but response dropped/lost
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

      // Return raw transport response (NOT yet external confirmation!)
      return {
        id: postId,
        title,
        slug,
        status: remotePost.status,
        date: new Date().toISOString(),
        environment: 'MOCK',
      };
    }

    // LIVE WordPress REST API Execution
    if (!this.apiUrl || !this.username || !this.applicationPassword) {
      throw new PublicationError('Live WordPress adapter requires active WP apiUrl, username, and applicationPassword');
    }

    const endpoint = `${this.apiUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts`;
    const basicAuth = Buffer.from(`${this.username}:${this.applicationPassword}`).toString('base64');

    const payload = {
      title,
      content,
      slug,
      status: status === 'publish' ? 'publish' : 'draft',
    };

    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${basicAuth}`,
          'Accept': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        throw new TimeoutError(`WordPress request timed out after ${this.timeoutMs}ms`);
      }
      throw new TimeoutError(`Network transport error to WordPress: ${err.message}`);
    }

    if (response.status === 401 || response.status === 403) {
      throw new AuthenticationError(`WordPress authentication failed (HTTP ${response.status})`, {
        statusCode: response.status,
      });
    }

    if (response.status >= 400 && response.status < 500) {
      const errText = await response.text();
      throw new PublicationError(`WordPress rejected post creation (HTTP ${response.status}): ${errText}`, {
        statusCode: response.status,
      });
    }

    if (!response.ok) {
      throw new TimeoutError(`WordPress server returned HTTP ${response.status}`);
    }

    const data = await response.json();
    return {
      id: String(data.id),
      title: data.title?.rendered || title,
      slug: data.slug || slug,
      status: data.status,
      date: data.date,
      link: data.link,
      environment: 'LIVE',
    };
  }

  async queryPostByOperationKey(operationKey) {
    const evidence = await this.queryPostEvidence({ operationKey });
    return evidence.post;
  }

  async queryPostBySlug(slug) {
    const evidence = await this.queryPostEvidence({ slug });
    return evidence.post;
  }

  async queryPostEvidence({ operationKey = null, slug = null, postId = null }) {
    if (this.mockMode) {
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

    // LIVE WordPress Query
    if (!this.apiUrl || !this.username || !this.applicationPassword) {
      throw new PublicationError('Live WordPress query requires active WP configuration');
    }

    const basicAuth = Buffer.from(`${this.username}:${this.applicationPassword}`).toString('base64');

    // Attempt query by slug or post ID
    if (postId) {
      try {
        const resp = await fetch(`${this.apiUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts/${postId}`, {
          headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Accept': 'application/json',
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (resp.ok) {
          const post = await resp.json();
          return {
            post: {
              id: String(post.id),
              title: post.title?.rendered,
              slug: post.slug,
              status: post.status,
            },
            conclusive: true,
            correlationKind: 'POST_ID',
            stale: false,
            reason: 'Direct post ID query confirmed',
          };
        }
      } catch (err) {
        // Fall through to slug search
      }
    }

    if (slug) {
      try {
        const resp = await fetch(`${this.apiUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&status=any`, {
          headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Accept': 'application/json',
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (resp.ok) {
          const list = await resp.json();
          if (Array.isArray(list) && list.length > 0) {
            const post = list[0];
            return {
              post: {
                id: String(post.id),
                title: post.title?.rendered,
                slug: post.slug,
                status: post.status,
              },
              conclusive: true,
              correlationKind: 'SLUG',
              stale: false,
              reason: 'Authoritative slug query confirmed',
            };
          }
        }
      } catch (err) {
        throw new PublicationError(`WordPress query failed: ${err.message}`);
      }
    }

    return {
      post: null,
      conclusive: false,
      correlationKind: 'NONE',
      stale: false,
      reason: 'Remote search returned 0 items; inconclusive without meta-key index verification',
    };
  }
}
