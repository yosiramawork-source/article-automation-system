/**
 * Pipeline Stage 1 & 2: Candidate Intake & Selection Stage
 * Responsibilities: Ingest topic candidate, evaluate and rank within explicit scope, and select eligible candidate
 */

import { ValidationError } from '../../core/errors.js';
import { CANDIDATE_STATUS } from '../../core/constants.js';

export function executeCandidateStage({
  candidateInput,
  candidateRepo,
  candidateIntake,
  ranking,
}) {
  let candidate;
  if (typeof candidateInput === 'string') {
    candidate = candidateRepo.findById(candidateInput);
    if (!candidate) {
      throw new ValidationError(`Candidate ID not found: ${candidateInput}`);
    }
  } else if (candidateInput.candidate_id && candidateRepo.findById(candidateInput.candidate_id)) {
    candidate = candidateRepo.findById(candidateInput.candidate_id);
  } else {
    candidate = candidateIntake.intake(candidateInput);
  }

  if (candidate.candidate_status === CANDIDATE_STATUS.SKIPPED) {
    return {
      success: false,
      status: 'SKIPPED',
      candidate,
      reason: candidate.decision_reason,
    };
  }

  // Pure ranking & selection within active candidate scope (Prioritas 1)
  ranking.evaluateAndRank([candidate]);
  candidate = ranking.selectNextEligibleCandidate([candidate.candidate_id]);

  if (!candidate) {
    return {
      success: false,
      status: 'NOT_ELIGIBLE',
      reason: 'Candidate not eligible for processing in current run scope',
    };
  }

  if (candidate.candidate_status === CANDIDATE_STATUS.HOLD) {
    return {
      success: false,
      status: 'HOLD',
      candidate,
      reason: candidate.decision_reason || 'Ineligible for processing',
    };
  }

  return {
    success: true,
    candidate,
  };
}
