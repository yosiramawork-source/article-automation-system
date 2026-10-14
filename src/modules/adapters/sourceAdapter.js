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
    this.seedUrls = Array.isArray(options.seedUrls) ? options.seedUrls : [];
    this.timeoutMs = Number(options.timeoutMs || 10000);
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
    const candidateUrls = [];
    if (options.sourceUrl) candidateUrls.push(options.sourceUrl);
    if (Array.isArray(options.sourceUrls)) candidateUrls.push(...options.sourceUrls);
    if (candidate.discovery?.source_url) candidateUrls.push(candidate.discovery.source_url);
    if (Array.isArray(candidate.discovery?.source_urls)) candidateUrls.push(...candidate.discovery.source_urls);
    if (Array.isArray(this.seedUrls)) candidateUrls.push(...this.seedUrls);

    const uniqueUrls = [...new Set(candidateUrls.filter((u) => typeof u === 'string' && u.trim().length > 0))];

    if (uniqueUrls.length === 0) {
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

    const accumulatedGaps = [];
    let bestPartialResult = null;

    for (const targetUrl of uniqueUrls) {
      let fetchResult;
      try {
        fetchResult = await safeHttpFetch(targetUrl, {
          timeoutMs: options.timeoutMs || this.timeoutMs || 10000,
          maxBytes: this.maxResponseBytes,
          allowLocalhost: this.allowLocalhost,
          allowedContentTypes: ['text', 'html', 'xml'],
          headers: {
            'User-Agent': 'ArticleAutomationEngine/1.0 (Public Research Client)',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8',
          },
        });
      } catch (err) {
        accumulatedGaps.push(`Transport or security check failed for ${targetUrl}: ${redactSecrets(err.message)}`);
        continue;
      }

      if (!fetchResult.ok) {
        accumulatedGaps.push(`Source ${targetUrl} returned HTTP error status ${fetchResult.status}`);
        continue;
      }

      const text = fetchResult.text;
      const finalUrl = fetchResult.finalUrl;
      let finalHostname = 'unknown';
      try {
        finalHostname = new URL(finalUrl).hostname;
      } catch {}

      // Extract title from HTML if available
      const titleMatch = text.match(/<title[^>]*>([^<]+)<\/title>/i);
      const pageTitle = titleMatch ? titleMatch[1].trim() : candidate.topic;

      // 1. Strip structural non-content elements to prevent navigation/chrome contamination
      const cleanedHtml = text
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, '')
        .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, '')
        .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, '')
        .replace(/<aside[^>]*>[\s\S]*?<\/aside>/gi, '')
        .replace(/<form[^>]*>[\s\S]*?<\/form>/gi, '')
        .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '');

      const cleanBody = cleanedHtml
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (cleanBody.length < 100) {
        accumulatedGaps.push(`Source ${finalUrl} content is empty or contains insufficient text data`);
        continue;
      }

      // 2. Source Relevance Assessment (Evaluated across whole document)
      const stopwords = new Set(['the', 'and', 'for', 'with', 'how', 'what', 'from', 'that', 'this', 'your', 'guide', 'best', 'in', 'on', 'to', 'of', 'a', 'an', 'basic', 'basics']);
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
        const offTopicResult = {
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
          gaps: [`Source text is off-topic: lacks relevant keywords for "${candidate.topic}"`, ...accumulatedGaps],
          relevance: { status: 'IRRELEVANT', matchedKeywords: [] },
        };
        if (!bestPartialResult) {
          bestPartialResult = offTopicResult;
        }
        accumulatedGaps.push(`Source ${finalUrl} is off-topic: lacks relevant keywords for "${candidate.topic}"`);
        continue;
      }

      // 3. Extract Substantive Article Content (Prefer <main> or <article>)
      const mainMatch = cleanedHtml.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
      const articleMatch = cleanedHtml.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
      const contentHtml = mainMatch ? mainMatch[1] : (articleMatch ? articleMatch[1] : cleanedHtml);

      // Convert block boundaries to newlines to preserve paragraph boundaries
      const blockText = contentHtml
        .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');

      const boilerplateRegex = /^(?:skip to|an official website|here's how you know|breadcrumb|careers|internships|all rights reserved|privacy policy|view transcript|quick links|on this page|related links|menu|table of contents|table \d+\.)\b|view transcript|training series|\bin tables?\s+\d/i;

      const paragraphs = blockText
        .split('\n')
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter((p) => p.length >= 60 && !p.endsWith('>>') && !p.startsWith('Find more') && !boilerplateRegex.test(p));

      if (paragraphs.length < 1) {
        const insufficientParaResult = {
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
          gaps: ['Source contains insufficient substantive paragraphs for extraction', ...accumulatedGaps],
          relevance: { status: 'RELEVANT', matchedKeywords: matchedWords },
        };
        if (!bestPartialResult) {
          bestPartialResult = insufficientParaResult;
        }
        accumulatedGaps.push(`Source ${finalUrl} contains insufficient substantive paragraphs for extraction`);
        continue;
      }

      // 4. Claim-to-Evidence Support Matching (Factual claim link)
      // Paragraph must reference topic subject (or related system/equipment) and possess specific claim evidence patterns
      const domainSystemNouns = ['system', 'unit', 'equipment', 'appliance', 'model', 'cop', 'hvac'];
      const hasTopicReference = (para) => {
        const lower = para.toLowerCase();
        const matchesTopicWord = topicWords.some((w) => {
          if (lower.includes(w)) return true;
          if (w.length >= 4) {
            const root = w.slice(0, Math.min(w.length, 5));
            if (lower.includes(root)) return true;
          }
          return false;
        });
        const matchesDomainNoun = domainSystemNouns.some((n) => lower.includes(n));
        return matchesTopicWord || matchesDomainNoun;
      };

      const benefitRegexes = [
        /\b(?:percent|%)\s*(?:energy|cost)?\s*savings?\b/i,
        /\b(?:saves?|saving)\s+(?:money|energy|costs?)\b/i,
        /\bcost[ -]effective(?:ness)?\b/i,
        /\b(?:energy|cost|lifetime)\s+savings?\b/i,
        /\b(?:seer2?|hspf2?|cop)\b/i,
        /\befficiency\s+(?:levels?|ratings?|standards?|gains?)\b/i,
        /\b(?:reduces?|lower(?:s)?|cut(?:s)?)\s+(?:energy|costs?|consumption|bills?)\b/i,
        /\blifetime\s+(?:energy\s+)?costs?\b/i,
        /\bcertified\s+laboratory\s+testing\b/i,
      ];

      const proceduralRegexes = [
        /\b(?:proper\s+)?install(?:ation|ing|ed)?\b/i,
        /\bmaintenance\b/i,
        /\bmaintain(?:ing|ed)?\b/i,
        /\bfilters?\b/i,
        /\bthermostats?\b/i,
        /\brefrigerants?\b/i,
        /\bsizing\b/i,
        /\bducts?\b/i,
        /\binspect(?:ion|ing|ed)?\b/i,
        /\bcharg(?:ing|e)\b/i,
        /\bclean(?:ing|ed)?\b/i,
        /\btuning\b/i,
        /\bprocedures?\b/i,
        /\bguidelines?\b/i,
        /\bspecifications?\b/i,
        /\bschedules?\b/i,
      ];

      const isIntroMandate = (text) => /mandate that agencies purchase|acquisition guidance for buying/i.test(text);

      const benefitPara = paragraphs.find((p) => {
        if (isIntroMandate(p)) return false;
        const lower = p.toLowerCase();
        return hasTopicReference(p) && benefitRegexes.some((regex) => regex.test(lower));
      });

      const proceduralPara = paragraphs.find((p) => {
        if (p === benefitPara || isIntroMandate(p)) return false;
        const lower = p.toLowerCase();
        return hasTopicReference(p) && proceduralRegexes.some((regex) => regex.test(lower));
      });

      const evidenceItems = [];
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

      const result = {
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
        gaps: missingClaims.length > 0 ? [`Source lacks factual evidence supporting claims: ${missingClaims.join(', ')}`, ...accumulatedGaps] : [...accumulatedGaps],
        relevance: {
          status: 'RELEVANT',
          matchedKeywords: matchedWords,
        },
      };

      if (isSufficient) {
        return result;
      }

      if (!bestPartialResult || result.evidence_items.length > bestPartialResult.evidence_items.length) {
        bestPartialResult = result;
      }
    }

    if (bestPartialResult) {
      return bestPartialResult;
    }

    // All attempted sources were unavailable or off-topic
    return {
      source: {
        url: uniqueUrls[0] || 'none',
        title: candidate.topic,
        kind: 'LIVE_SOURCE',
        accessed_at: new Date().toISOString(),
      },
      evidence_items: [],
      verification_status: 'UNAVAILABLE',
      risk_context: { topic_risk: 'high', verification_depth: 'standard' },
      conflicts: [],
      gaps: accumulatedGaps.length > 0 ? accumulatedGaps : ['All candidate source URLs failed retrieval or verification'],
    };
  }
}
