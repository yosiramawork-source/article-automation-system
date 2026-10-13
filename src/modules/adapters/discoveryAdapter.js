/**
 * Topic Discovery Adapter (MOD-001 Boundary)
 * Ingests topics from public, legal RSS/Atom feeds with full provenance tracking
 * References: RULE-001, RULE-003, INV-001
 */

import { safeHttpFetch } from '../../core/urlSafety.js';

export class DiscoveryAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.timeoutMs = Number(options.timeoutMs || 10000);
    this.maxResponseBytes = Number(options.maxResponseBytes || 2 * 1024 * 1024); // 2MB limit
    this.allowLocalhost = options.allowLocalhost !== false; // permitted for local socket tests unless explicitly disabled
    this.mockFeedItems = options.mockFeedItems || [
      {
        title: 'Energy Efficiency Innovations in Modern Residential Heat Pumps',
        link: 'https://www.energy.gov/articles/energy-efficiency-innovations-heat-pumps',
        pubDate: '2026-10-10T12:00:00Z',
        feedTitle: 'U.S. Department of Energy News',
      },
      {
        title: 'Indoor Air Quality Standards Updated for Commercial Buildings',
        link: 'https://www.epa.gov/newsreleases/indoor-air-quality-standards-updated',
        pubDate: '2026-10-11T09:30:00Z',
        feedTitle: 'EPA News Releases',
      },
    ];
  }

  _validateFeedUrl(feedUrl) {
    if (!feedUrl || typeof feedUrl !== 'string') {
      throw new Error('Feed URL is required');
    }
    let parsed;
    try {
      parsed = new URL(feedUrl);
    } catch {
      throw new Error(`Invalid URL format: ${feedUrl}`);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Forbidden protocol "${parsed.protocol}": only http and https are allowed for feed discovery`);
    }

    const host = parsed.hostname.toLowerCase();
    // Protect against private IP spaces / loopback unless explicitly allowed in test
    if (!this.allowLocalhost) {
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('172.16.') ||
        host.endsWith('.local') ||
        host.endsWith('.internal')
      ) {
        throw new Error(`Access to private or local network address "${host}" is forbidden`);
      }
    }
    return parsed;
  }

  async discoverFromFeed(feedUrl, { maxItems = 10, category = 'Energy & Home' } = {}) {
    if (this.mockMode) {
      return this.mockFeedItems.slice(0, maxItems).map((item) => ({
        topic: item.title,
        category,
        discovery: {
          origin: 'FEED_FIXTURE',
          source_url: item.link,
          feed_title: item.feedTitle || 'Mock Public Feed',
          entry_published_at: item.pubDate,
          fetched_at: new Date().toISOString(),
        },
        opportunityInputs: {
          search_intent: 'observed_from_news_lead',
          competition: 'unavailable',
          demand: 'unavailable',
          value_add: 'informative_synthesis',
        },
      }));
    }

    // LIVE Feed Discovery
    const fetchResult = await safeHttpFetch(feedUrl, {
      timeoutMs: this.timeoutMs,
      maxBytes: this.maxResponseBytes,
      allowLocalhost: this.allowLocalhost,
      allowedContentTypes: ['xml', 'text', 'rss', 'atom'],
      headers: {
        'User-Agent': 'ArticleAutomationEngine/1.0 (Public Feed Reader)',
        'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      },
    });

    if (!fetchResult.ok) {
      throw new Error(`Feed server returned HTTP ${fetchResult.status} for ${feedUrl}`);
    }

    const items = this.parseFeedXml(fetchResult.text);

    // Deduplicate items by link and title
    const seen = new Set();
    const deduplicated = [];
    for (const item of items) {
      const key = `${item.link}|${item.title}`.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(item);
      }
    }

    const finalHostname = new URL(fetchResult.finalUrl).hostname;

    return deduplicated.slice(0, maxItems).map((item) => ({
      topic: item.title,
      category,
      discovery: {
        origin: 'FEED_DISCOVERY',
        source_url: item.link,
        feed_title: item.feedTitle || finalHostname,
        entry_published_at: item.pubDate || new Date().toISOString(),
        fetched_at: new Date().toISOString(),
      },
      opportunityInputs: {
        search_intent: 'observed_from_news_lead',
        competition: 'unavailable',
        demand: 'unavailable',
        value_add: 'informative_synthesis',
      },
    }));
  }

  parseFeedXml(xml) {
    const results = [];

    // Extract feed title
    const feedTitleMatch = xml.match(/<title[^>]*>([^<]+)<\/title>/i);
    const feedTitle = feedTitleMatch ? feedTitleMatch[1].trim() : 'Public Feed';

    // RSS <item> parsing
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match;
    while ((match = itemRegex.exec(xml)) !== null) {
      const itemBlock = match[1];
      const titleM = itemBlock.match(/<title[^>]*>([^<]+)<\/title>/i);
      const linkM = itemBlock.match(/<link[^>]*>([^<]+)<\/link>/i);
      const dateM = itemBlock.match(/<pubDate[^>]*>([^<]+)<\/pubDate>/i);

      if (titleM && linkM) {
        results.push({
          title: this.cleanXmlEntities(titleM[1].trim()),
          link: linkM[1].trim(),
          pubDate: dateM ? new Date(dateM[1].trim()).toISOString() : new Date().toISOString(),
          feedTitle,
        });
      }
    }

    // Atom <entry> fallback
    if (results.length === 0) {
      const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
      let eMatch;
      while ((eMatch = entryRegex.exec(xml)) !== null) {
        const entryBlock = eMatch[1];
        const titleM = entryBlock.match(/<title[^>]*>([^<]+)<\/title>/i);
        const linkM = entryBlock.match(/<link[^>]*href=["']([^"']+)["']/i);
        const dateM = entryBlock.match(/<(?:published|updated)[^>]*>([^<]+)<\/(?:published|updated)>/i);

        if (titleM && linkM) {
          results.push({
            title: this.cleanXmlEntities(titleM[1].trim()),
            link: linkM[1].trim(),
            pubDate: dateM ? new Date(dateM[1].trim()).toISOString() : new Date().toISOString(),
            feedTitle,
          });
        }
      }
    }

    return results;
  }

  cleanXmlEntities(str) {
    return str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')
      .trim();
  }
}
