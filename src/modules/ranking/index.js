/**
 * MOD-002: Ranking and Selection
 * References: CONTRACT-002, RULE-003, RULE-004, INV-B-003, STATUS-001
 */

import { generateId } from '../../core/utils.js';
import { CANDIDATE_STATUS } from '../../core/constants.js';

export class OpportunityRanking {
  constructor({ candidateRepo, eventRepo }) {
    this.candidateRepo = candidateRepo;
    this.eventRepo = eventRepo;
  }

  evaluateAndRank(candidates) {
    const scored = candidates.map((cand) => {
      const inputs = cand.opportunity_inputs || {};
      const missingSignals = [];

      // Check signal availability without fabricating missing data (RULE-003)
      if (inputs.search_intent === undefined) missingSignals.push('search_intent');
      if (inputs.competition === undefined) missingSignals.push('competition');
      if (inputs.demand === undefined) missingSignals.push('demand');
      if (inputs.value_add === undefined) missingSignals.push('value_add');

      // Deterministic scoring based on available signals
      let score = 50; // base score
      if (inputs.search_intent === 'high') score += 20;
      else if (inputs.search_intent === 'medium') score += 10;

      if (inputs.competition === 'low') score += 15;
      else if (inputs.competition === 'high') score -= 10;

      if (typeof inputs.demand === 'number') score += Math.min(20, inputs.demand);
      if (typeof inputs.value_add === 'number') score += Math.min(15, inputs.value_add);

      return {
        candidate: cand,
        score,
        missingSignals,
      };
    });

    // Sort descending by score, deterministic tie-breaker by created_at / candidate_id
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.candidate.candidate_id.localeCompare(b.candidate.candidate_id);
    });

    const now = new Date().toISOString();
    const rankedCandidates = scored.map((item, index) => {
      const rankPosition = index + 1;
      const rankingData = {
        rank_position: rankPosition,
        score: item.score,
        missing_signals: item.missingSignals,
        evaluated_at: now,
      };

      this.candidateRepo.updateRanking(item.candidate.candidate_id, rankingData);

      // Only transition to EVALUATED if currently DISCOVERED
      if (item.candidate.candidate_status === CANDIDATE_STATUS.DISCOVERED) {
        this.candidateRepo.updateStatus(
          item.candidate.candidate_id,
          CANDIDATE_STATUS.EVALUATED,
          `Ranked position ${rankPosition} with score ${item.score}`
        );
      }

      const updated = this.candidateRepo.findById(item.candidate.candidate_id);

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'INFO',
          event_type: 'CANDIDATE_RANKED',
          stage: 'ranking',
          outcome: 'EVALUATED',
          related_refs: { candidateId: updated.candidate_id },
          safe_details: { rankPosition, score: item.score, missingSignals: item.missingSignals },
        });
      }

      return updated;
    });

    return rankedCandidates;
  }

  selectNextEligibleCandidate(scope = null) {
    let candidateIdsScope = null;
    if (Array.isArray(scope)) {
      candidateIdsScope = new Set(scope);
    } else if (scope && typeof scope === 'object' && Array.isArray(scope.candidateIds)) {
      candidateIdsScope = new Set(scope.candidateIds);
    }

    const all = this.candidateRepo.findAll();

    // Filter to candidates that have been ranked and are eligible for selection (RULE-004)
    // Exclude SKIPPED, HOLD, IN_PIPELINE, COMPLETED, or already SELECTED
    const eligible = all.filter((c) => {
      if (candidateIdsScope && !candidateIdsScope.has(c.candidate_id)) {
        return false;
      }
      return (
        (c.candidate_status === CANDIDATE_STATUS.EVALUATED || c.candidate_status === CANDIDATE_STATUS.DISCOVERED) &&
        c.candidate_status !== CANDIDATE_STATUS.HOLD &&
        c.candidate_status !== CANDIDATE_STATUS.SKIPPED &&
        c.candidate_status !== CANDIDATE_STATUS.SELECTED &&
        c.candidate_status !== CANDIDATE_STATUS.IN_PIPELINE &&
        c.candidate_status !== CANDIDATE_STATUS.COMPLETED
      );
    });

    if (eligible.length === 0) return null;

    // Sort by rank_position ascending
    eligible.sort((a, b) => {
      const rankA = a.ranking?.rank_position ?? 999999;
      const rankB = b.ranking?.rank_position ?? 999999;
      return rankA - rankB;
    });

    const selected = eligible[0];
    const updated = this.candidateRepo.updateStatus(
      selected.candidate_id,
      CANDIDATE_STATUS.SELECTED,
      `Selected as highest eligible priority (Rank #${selected.ranking?.rank_position ?? 'unranked'})`
    );

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'CANDIDATE_SELECTED',
        stage: 'selection',
        outcome: 'SELECTED',
        related_refs: { candidateId: updated.candidate_id },
        safe_details: { rankPosition: selected.ranking?.rank_position },
      });
    }

    return updated;
  }
}
