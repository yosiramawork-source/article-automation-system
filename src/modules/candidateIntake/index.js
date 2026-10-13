/**
 * MOD-001: Candidate Intake and Deduplication
 * References: CONTRACT-001, RULE-001, RULE-002, INV-001, INV-002, STATUS-001
 */

import { generateId, normalizeTopic } from '../../core/utils.js';
import { ValidationError } from '../../core/errors.js';
import { CANDIDATE_STATUS } from '../../core/constants.js';

export class CandidateIntake {
  constructor({ candidateRepo, eventRepo }) {
    this.candidateRepo = candidateRepo;
    this.eventRepo = eventRepo;
  }

  intake({ topic, category = null, language = 'en', targetMarket = 'US', discovery, opportunityInputs = null }) {
    if (!topic || typeof topic !== 'string' || !topic.trim()) {
      throw new ValidationError('Topic must be a non-empty string');
    }

    if (!discovery || !discovery.origin) {
      throw new ValidationError('Discovery origin and context are required');
    }

    const dedupeKey = normalizeTopic(topic);
    if (!dedupeKey) {
      throw new ValidationError('Topic could not be normalized to a valid dedupe key');
    }

    // Check for existing candidates with same dedupe_key (RULE-002)
    const existing = this.candidateRepo.findByDedupeKey(dedupeKey);
    const now = new Date().toISOString();

    if (existing.length > 0) {
      const primary = existing[0];
      // Create candidate record marked SKIPPED with traceable duplicate relation
      const candidateId = generateId('cand');
      const candidate = this.candidateRepo.create({
        candidate_id: candidateId,
        topic: topic.trim(),
        category,
        language,
        target_market: targetMarket,
        discovery: {
          origin: discovery.origin,
          context: discovery.context || 'inbound lead',
          discovered_at: discovery.discovered_at || now,
        },
        opportunity_inputs: opportunityInputs,
        ranking: null,
        dedupe_key: dedupeKey,
        related_candidate_ids: [primary.candidate_id],
        candidate_status: CANDIDATE_STATUS.SKIPPED,
        decision_reason: `Duplicate equivalent of existing candidate ${primary.candidate_id}`,
      });

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'CANDIDATE_SKIPPED_DUPLICATE',
          stage: 'discovery',
          outcome: 'SKIPPED',
          related_refs: { candidateId: candidate.candidate_id, existingCandidateId: primary.candidate_id },
          safe_details: { dedupeKey, reason: candidate.decision_reason },
        });
      }

      return candidate;
    }

    // New distinct candidate
    const candidateId = generateId('cand');
    const candidate = this.candidateRepo.create({
      candidate_id: candidateId,
      topic: topic.trim(),
      category,
      language,
      target_market: targetMarket,
      discovery: {
        origin: discovery.origin,
        context: discovery.context || 'inbound lead',
        discovered_at: discovery.discovered_at || now,
      },
      opportunity_inputs: opportunityInputs,
      ranking: null,
      dedupe_key: dedupeKey,
      related_candidate_ids: [],
      candidate_status: CANDIDATE_STATUS.DISCOVERED,
      decision_reason: 'Newly discovered distinct candidate',
    });

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'CANDIDATE_DISCOVERED',
        stage: 'discovery',
        outcome: 'DISCOVERED',
        related_refs: { candidateId: candidate.candidate_id },
        safe_details: { dedupeKey, category },
      });
    }

    return candidate;
  }
}
