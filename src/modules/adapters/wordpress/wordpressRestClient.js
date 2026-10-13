/**
 * WordPress REST Client
 * Handles real HTTP communication to the WordPress REST API (/wp-json/wp/v2/posts)
 * References: CONTRACT-008, RULE-034, RULE-035, INV-012
 */

import { PublicationError, TimeoutError, AuthenticationError } from '../../../core/errors.js';

export class WordPressRestClient {
  constructor(options = {}) {
    this.targetSiteRef = options.targetSiteRef || 'wordpress_production_site';
    this.apiUrl = options.apiUrl || '';
    this.username = options.username || '';
    this.applicationPassword = options.applicationPassword || '';
    this.timeoutMs = Number(options.timeoutMs || 10000);
  }

  _getAuthHeader() {
    if (!this.username || !this.applicationPassword) {
      return null;
    }
    return `Basic ${Buffer.from(`${this.username}:${this.applicationPassword}`).toString('base64')}`;
  }

  async createPost({ operationKey, title, content, slug, status = 'publish' }) {
    if (!this.apiUrl || !this.username || !this.applicationPassword) {
      throw new PublicationError('Live WordPress adapter requires active WP apiUrl, username, and applicationPassword');
    }

    const endpoint = `${this.apiUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts`;
    const authHeader = this._getAuthHeader();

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
          'Authorization': authHeader,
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

  async queryPostEvidence({ operationKey = null, slug = null, postId = null }) {
    if (!this.apiUrl || !this.username || !this.applicationPassword) {
      throw new PublicationError('Live WordPress query requires active WP configuration');
    }

    const authHeader = this._getAuthHeader();

    // Attempt query by direct post ID
    if (postId) {
      try {
        const resp = await fetch(`${this.apiUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts/${postId}`, {
          headers: {
            'Authorization': authHeader,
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

    // Query by slug
    if (slug) {
      try {
        const resp = await fetch(`${this.apiUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&status=any`, {
          headers: {
            'Authorization': authHeader,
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
