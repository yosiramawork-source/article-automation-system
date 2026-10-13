/**
 * Topic Discovery Adapter (MOD-001 Boundary)
 * Ingests topics from public, legal RSS/Atom feeds with full provenance tracking
 * References: RULE-001, RULE-003, INV-001
 */

export class DiscoveryAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.timeoutMs = Number(options.timeoutMs || 10000);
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

  async discoverFromFeed(feedUrl, { maxItems = 10, category = 'Energy & Home' } = {}) {
    if (this.mockMode) {
      return this.mockFeedItems.slice(0, maxItems).map((item) => ({
        topic: item.title,
        category,
        discovery: {
          origin: 'FEED_DISCOVERY',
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
    if (!feedUrl || (!feedUrl.startsWith('http://') && !feedUrl.startsWith('https://'))) {
      throw new Error('Valid public HTTP/HTTPS feed URL is required for live discovery');
    }

    let response;
    try {
      response = await fetch(feedUrl, {
        headers: {
          'User-Agent': 'ArticleAutomationEngine/1.0 (Public Feed Reader)',
          'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new Error(`Failed to fetch public feed from ${feedUrl}: ${err.message}`);
    }

    if (!response.ok) {
      throw new Error(`Feed server returned HTTP ${response.status} for ${feedUrl}`);
    }

    const xmlText = await response.text();
    const items = this.parseFeedXml(xmlText);

    return items.slice(0, maxItems).map((item) => ({
      topic: item.title,
      category,
      discovery: {
        origin: 'FEED_DISCOVERY',
        source_url: item.link,
        feed_title: item.feedTitle || new URL(feedUrl).hostname,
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
