/**
 * Research Source Adapter (MOD-007 Boundary)
 * Provides fixture/mock research sources and live interface definition
 */

import { safeHttpFetch } from '../../core/urlSafety.js';
import { redactSecrets } from '../../core/utils.js';

export class ResearchSourceAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.fixtures = options.fixtures || new Map();
    this.maxResponseBytes = Number(options.maxResponseBytes || 2 * 1024 * 1024);
    this.allowLocalhost = options.allowLocalhost !== false;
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
    if (!targetUrl || typeof targetUrl !== 'string') {
      return {
        source: {
          url: 'none',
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

    let fetchResult;
    try {
      fetchResult = await safeHttpFetch(targetUrl, {
        timeoutMs: options.timeoutMs || 10000,
        maxBytes: this.maxResponseBytes,
        allowLocalhost: this.allowLocalhost,
        allowedContentTypes: ['text', 'html', 'xml'],
        headers: {
          'User-Agent': 'ArticleAutomationEngine/1.0 (Public Research Client)',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8',
        },
      });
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
        gaps: [`Transport or security check failed: ${redactSecrets(err.message)}`],
      };
    }

    if (!fetchResult.ok) {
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
        gaps: [`Source returned HTTP error status ${fetchResult.status}`],
      };
    }

    const text = fetchResult.text;
    const finalUrl = fetchResult.finalUrl;
    const finalHostname = new URL(finalUrl).hostname;

    // Extract title from HTML if available
    const titleMatch = text.match(/<title[^>]*>([^<]+)<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].trim() : candidate.topic;

    // Clean html tags to plain text
    const cleanBody = text
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleanBody.length < 100) {
      return {
        source: {
          url: finalUrl,
          title: pageTitle,
          publisher: finalHostname,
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

    // 1. Source Relevance Assessment (Heuristic keyword presence)
    const stopwords = new Set(['the', 'and', 'for', 'with', 'how', 'what', 'from', 'that', 'this', 'your', 'guide', 'best', 'in', 'on', 'to', 'of', 'a', 'an']);
    const topicWords = (candidate.topic || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !stopwords.has(w));

    const cleanLower = cleanBody.toLowerCase();
    const matchedWords = topicWords.filter((w) => cleanLower.includes(w));
    const matchRatio = topicWords.length > 0 ? (matchedWords.length / topicWords.length) : 1;
    const isTopicallyRelevant = topicWords.length <= 2
      ? matchedWords.length >= 1
      : (matchedWords.length >= 2 || matchRatio >= 0.4);

    if (!isTopicallyRelevant) {
      return {
        source: {
          url: finalUrl,
          title: pageTitle,
          publisher: finalHostname,
          kind: 'LIVE_SOURCE',
          accessed_at: new Date().toISOString(),
        },
        evidence_items: [],
        verification_status: 'INSUFFICIENT',
        risk_context: { topic_risk: 'high', verification_depth: 'standard' },
        conflicts: [],
        gaps: [`Source text is off-topic: lacks relevant keywords for "${candidate.topic}"`],
        relevance: { status: 'IRRELEVANT', matchedKeywords: [] },
      };
    }

    // 2. Evidence Availability (Extract substantial candidate paragraphs)
    const paragraphs = cleanBody
      .split(/(?<=[.?!])\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 35);

    if (paragraphs.length < 2) {
      return {
        source: {
          url: finalUrl,
          title: pageTitle,
          publisher: finalHostname,
          kind: 'LIVE_SOURCE',
          accessed_at: new Date().toISOString(),
        },
        evidence_items: [],
        verification_status: 'INSUFFICIENT',
        risk_context: { topic_risk: 'high', verification_depth: 'standard' },
        conflicts: [],
        gaps: ['Source contains insufficient factual sentences for extraction'],
        relevance: { status: 'RELEVANT', matchedKeywords: matchedWords },
      };
    }

    // 3. Claim-to-Evidence Support Matching (Factual claim link)
    const evidenceItems = [];
    const benefitIndicators = ['percent', 'efficiency', 'save', 'saving', 'benefit', 'advantage', 'cost', 'reduce', 'improve', 'performance', 'tested', 'certified', 'result'];
    const proceduralIndicators = ['step', 'install', 'maintenance', 'clean', 'require', 'measure', 'calculate', 'optimize', 'schedule', 'procedure', 'practice', 'guideline', 'standard'];

    const benefitPara = paragraphs.find((p) => benefitIndicators.some((ind) => p.toLowerCase().includes(ind)));
    const proceduralPara = paragraphs.find((p) => p !== benefitPara && proceduralIndicators.some((ind) => p.toLowerCase().includes(ind)));

    if (benefitPara) {
      evidenceItems.push({
        claim_ref: 'claim_core_benefit',
        support: `Extracted benefit evidence: ${benefitPara.slice(0, 300)}`,
        evidence_kind: 'extracted_text',
      });
    }

    if (proceduralPara) {
      evidenceItems.push({
        claim_ref: 'claim_practical_steps',
        support: `Extracted procedural evidence: ${proceduralPara.slice(0, 300)}`,
        evidence_kind: 'extracted_text',
      });
    }

    // Check coverage against requested planned claims
    const plannedClaims = options.plannedClaims || ['claim_core_benefit', 'claim_practical_steps'];
    const supportedRefs = new Set(evidenceItems.map((e) => e.claim_ref));
    const missingClaims = plannedClaims.filter((c) => !supportedRefs.has(c));
    const isSufficient = missingClaims.length === 0;

    return {
      source: {
        url: finalUrl,
        title: pageTitle,
        publisher: finalHostname,
        kind: 'LIVE_SOURCE',
        accessed_at: new Date().toISOString(),
      },
      evidence_items: evidenceItems,
      verification_status: isSufficient ? 'SUFFICIENT' : 'INSUFFICIENT',
      risk_context: {
        topic_risk: isSufficient ? 'low' : 'high',
        verification_depth: 'standard',
        verification_confidence: isSufficient ? 'HEURISTIC_AUTOMATED' : 'UNVERIFIED',
      },
      conflicts: [],
      gaps: missingClaims.length > 0 ? [`Source lacks factual evidence supporting claims: ${missingClaims.join(', ')}`] : [],
      relevance: {
        status: 'RELEVANT',
        matchedKeywords: matchedWords,
      },
    };
  }
}
