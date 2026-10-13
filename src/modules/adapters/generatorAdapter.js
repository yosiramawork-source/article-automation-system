/**
 * Generator Adapter Boundary (MOD-007 Boundary)
 * Interfaces with AI Model generator or mock fixtures
 * References: RULE-016, RULE-018
 */

import {
  GenerationError,
  AuthenticationError,
  RateLimitError,
  TimeoutError,
  ExternalServerError,
} from '../../core/errors.js';
import { redactSecrets } from '../../core/utils.js';

export class GeneratorAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.apiKey = options.apiKey || '';
    this.baseUrl = (options.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.model = options.model || 'gpt-4o-mini';
    this.timeoutMs = Number(options.timeoutMs || 30000);
    this.costPer1kPrompt = Number(options.costPer1kPrompt || 0.00015);
    this.costPer1kCompletion = Number(options.costPer1kCompletion || 0.0006);
    this.fixtures = options.fixtures || new Map();
  }

  setFixture(candidateId, result) {
    this.fixtures.set(candidateId, result);
  }

  async generateDraft(candidate, researchRecords = []) {
    if (this.mockMode) {
      if (this.fixtures.has(candidate.candidate_id)) {
        const fixture = this.fixtures.get(candidate.candidate_id);
        if (fixture instanceof Error) throw fixture;
        return this.validateOutput(fixture, candidate);
      }

      // Default mock article generator
      const draft = {
        title: `Comprehensive Guide: ${candidate.topic}`,
        slug: candidate.dedupe_key,
        body: `
# Comprehensive Guide: ${candidate.topic}

## Introduction
Finding the right solution for ${candidate.topic.toLowerCase()} can significantly improve your daily workflow and comfort. In this practical guide, we synthesize key findings and verified evidence.

## Key Insights and Evidence
Based on research from reliable industry benchmarks, there are several foundational aspects to understand. Testing reveals clear advantages when following established guidelines.

## Practical Steps
1. Assess your immediate requirements.
2. Compare alternatives based on verified performance metrics.
3. Follow regular maintenance schedules.

## Conclusion
Making an informed choice ensures long-term value and dependable results.
        `.trim(),
        language: 'en',
        category: candidate.category || 'General',
        usage: {
          promptTokens: 420,
          completionTokens: 250,
          costAmount: 0.0025,
          valueKind: 'ACTUAL',
        },
      };

      return this.validateOutput(draft);
    }

    // LIVE AI Generator Execution via OpenAI-compatible REST API
    if (!this.apiKey) {
      throw new GenerationError('Live generator adapter requires valid AI API key');
    }

    const evidenceSnippets = researchRecords
      .flatMap((r) => r.evidence_items || [])
      .map((item) => `- [${item.claim_ref}] ${item.support}`)
      .join('\n');

    const prompt = `Write a comprehensive, original, structured informational article about "${candidate.topic}".
Category: ${candidate.category || 'General'}
Verified Evidence to incorporate:
${evidenceSnippets || 'No additional evidence provided.'}

Output MUST be a valid JSON object with the following fields:
- "title": A clear, informative headline (no sensational clickbait)
- "slug": A clean url-friendly slug
- "body": The full article in markdown including Introduction, Key Insights, Practical Steps, and Conclusion
- "language": "en"
- "category": "${candidate.category || 'General'}"
Respond ONLY with the JSON object.`;

    const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: 'You are an expert editorial writer creating informative, honest articles.' },
            { role: 'user', content: prompt },
          ],
          temperature: 0.7,
          stream: false,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        throw new TimeoutError(`AI model generation request timed out after ${this.timeoutMs}ms`);
      }
      throw new TimeoutError(`Network transport error to AI provider: ${redactSecrets(err.message)}`);
    }

    if (response.status === 401 || response.status === 403) {
      throw new AuthenticationError(`AI provider authentication failed (HTTP ${response.status})`, {
        statusCode: response.status,
      });
    }

    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      const retryAfterSeconds = retryAfter ? (isNaN(Number(retryAfter)) ? 60 : Number(retryAfter)) : null;
      throw new RateLimitError('AI provider rate limit reached (HTTP 429)', {
        statusCode: 429,
        retryAfterSeconds,
      });
    }

    if (response.status === 504) {
      const errBody = await response.text();
      throw new TimeoutError(`AI provider gateway timeout (HTTP 504): ${redactSecrets(errBody)}`, {
        statusCode: 504,
      });
    }

    if (response.status >= 500) {
      const errBody = await response.text();
      throw new ExternalServerError(`AI provider server error (HTTP ${response.status}): ${redactSecrets(errBody)}`, {
        statusCode: response.status,
      });
    }

    if (!response.ok) {
      const errBody = await response.text();
      throw new GenerationError(`AI provider returned HTTP ${response.status}: ${redactSecrets(errBody)}`, {
        statusCode: response.status,
      });
    }

    const data = await response.json();
    const rawContent = data.choices?.[0]?.message?.content;
    if (!rawContent || !rawContent.trim()) {
      throw new GenerationError('AI provider returned empty response content');
    }

    let parsed;
    try {
      // Clean possible markdown code fences around JSON
      const jsonStr = rawContent.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      parsed = JSON.parse(jsonStr);
    } catch (err) {
      throw new GenerationError(`Failed to parse structured JSON from AI provider: ${redactSecrets(err.message)}`);
    }

    const hasUsage = Boolean(data.usage && typeof data.usage.prompt_tokens === 'number');
    const promptTokens = hasUsage ? data.usage.prompt_tokens : 0;
    const completionTokens = hasUsage ? (data.usage.completion_tokens || 0) : 0;
    const hasPricing = Boolean(this.costPer1kPrompt > 0 || this.costPer1kCompletion > 0);
    const costAmount = (hasUsage && hasPricing)
      ? ((promptTokens / 1000) * this.costPer1kPrompt + (completionTokens / 1000) * this.costPer1kCompletion)
      : null;
    const costStatus = (hasUsage && hasPricing) ? 'ACTUAL' : 'UNAVAILABLE';

    const draft = {
      title: parsed.title,
      slug: parsed.slug || candidate.dedupe_key,
      body: parsed.body,
      language: parsed.language || 'en',
      category: parsed.category || candidate.category || 'General',
      usage: {
        promptTokens,
        completionTokens,
        costAmount,
        costStatus,
        valueKind: hasUsage ? 'ACTUAL' : 'UNAVAILABLE',
      },
    };

    return this.validateOutput(draft);
  }

  validateOutput(output, candidate = {}) {
    if (!output) {
      throw new GenerationError('Generation output is empty or null');
    }
    if (!output.title || typeof output.title !== 'string' || !output.title.trim()) {
      throw new GenerationError('Generated output is missing a valid title');
    }
    if (!output.body || typeof output.body !== 'string' || output.body.trim().length < 50) {
      throw new GenerationError('Generated output body is empty, truncated, or insufficient in length');
    }
    if (!output.slug || typeof output.slug !== 'string') {
      output.slug = candidate.dedupe_key || 'draft-slug';
    }

    return output;
  }
}
