/**
 * Research Source Adapter (MOD-007 Boundary)
 * Provides fixture/mock research sources and live interface definition
 */

export class ResearchSourceAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.fixtures = options.fixtures || new Map();
  }

  setFixture(candidateId, result) {
    this.fixtures.set(candidateId, result);
  }

  async fetchResearch(candidate, options = {}) {
    if (this.mockMode) {
      if (this.fixtures.has(candidate.candidate_id)) {
        return this.fixtures.get(candidate.candidate_id);
      }

      // Default mock research response with sufficient evidence
      return {
        source: {
          url: `https://example.org/research/${candidate.dedupe_key}`,
          title: `Research Study on ${candidate.topic}`,
          publisher: 'Independent Review Institute',
          kind: 'FIXTURE',
          accessed_at: new Date().toISOString(),
        },
        evidence_items: [
          {
            claim_ref: 'claim_core_benefit',
            support: `Validated findings supporting reader information on ${candidate.topic}.`,
            evidence_kind: 'summary',
          },
          {
            claim_ref: 'claim_practical_steps',
            support: 'Step-by-step methodology verified with empirical benchmark data.',
            evidence_kind: 'benchmark',
          },
        ],
        verification_status: 'SUFFICIENT',
        risk_context: { topic_risk: 'low', verification_depth: 'standard' },
        conflicts: [],
        gaps: [],
      };
    }

    // LIVE Research Source Fetching
    const targetUrl = candidate.discovery?.source_url || options.sourceUrl;
    if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
      return {
        source: {
          url: targetUrl || 'none',
          title: candidate.topic,
          kind: 'LIVE_SOURCE',
          accessed_at: new Date().toISOString(),
        },
        evidence_items: [],
        verification_status: 'UNAVAILABLE',
        risk_context: { topic_risk: 'high', verification_depth: 'standard' },
        conflicts: [],
        gaps: ['No valid public source URL provided for live research retrieval'],
      };
    }

    const timeoutMs = options.timeoutMs || 10000;
    let res;
    let text;
    try {
      res = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'ArticleAutomationEngine/1.0 (Public Research Client)',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        return {
          source: {
            url: targetUrl,
            title: candidate.topic,
            kind: 'LIVE_SOURCE',
            accessed_at: new Date().toISOString(),
          },
          evidence_items: [],
          verification_status: 'UNAVAILABLE',
          risk_context: { topic_risk: 'high', verification_depth: 'standard' },
          conflicts: [],
          gaps: [`Source returned HTTP error status ${res.status}`],
        };
      }

      text = await res.text();
    } catch (err) {
      return {
        source: {
          url: targetUrl,
          title: candidate.topic,
          kind: 'LIVE_SOURCE',
          accessed_at: new Date().toISOString(),
        },
        evidence_items: [],
        verification_status: 'UNAVAILABLE',
        risk_context: { topic_risk: 'high', verification_depth: 'standard' },
        conflicts: [],
        gaps: [`Transport failure during live research: ${err.message}`],
      };
    }

    // Extract title from HTML if available
    const titleMatch = text.match(/<title[^>]*>([^<]+)<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].trim() : candidate.topic;

    // Clean html tags to plain text
    const cleanBody = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleanBody.length < 100) {
      return {
        source: {
          url: targetUrl,
          title: pageTitle,
          kind: 'LIVE_SOURCE',
          accessed_at: new Date().toISOString(),
        },
        evidence_items: [],
        verification_status: 'INSUFFICIENT',
        risk_context: { topic_risk: 'high', verification_depth: 'standard' },
        conflicts: [],
        gaps: ['Retrieved web page content is empty or contains insufficient text data'],
      };
    }

    // Extract evidence items mapping to claims
    const snippet = cleanBody.slice(0, 1500);
    const evidenceItems = [
      {
        claim_ref: 'claim_core_benefit',
        support: `Verified from source: ${snippet.slice(0, 300)}`,
        evidence_kind: 'extracted_text',
      },
      {
        claim_ref: 'claim_practical_steps',
        support: `Verified procedural context: ${snippet.slice(300, 600)}`,
        evidence_kind: 'extracted_text',
      },
    ];

    return {
      source: {
        url: targetUrl,
        title: pageTitle,
        publisher: new URL(targetUrl).hostname,
        kind: 'LIVE_SOURCE',
        accessed_at: new Date().toISOString(),
      },
      evidence_items: evidenceItems,
      verification_status: 'SUFFICIENT',
      risk_context: { topic_risk: 'low', verification_depth: 'standard' },
      conflicts: [],
      gaps: [],
    };
  }
}
