/**
 * MOD-003: Research and Evidence Management
 * References: CONTRACT-003, RULE-007 to RULE-010, QCR-001, QCR-002, ENTITY-002
 */

import { generateId } from '../../core/utils.js';
import { SourceVerificationError, ValidationError } from '../../core/errors.js';
import { VERIFICATION_STATUS, CANDIDATE_STATUS } from '../../core/constants.js';

export class ResearchManager {
  constructor({ researchRepo, candidateRepo, eventRepo, sourceAdapter }) {
    this.researchRepo = researchRepo;
    this.candidateRepo = candidateRepo;
    this.eventRepo = eventRepo;
    this.sourceAdapter = sourceAdapter;
  }

  async performResearch(candidateId, plannedClaims = ['claim_core_benefit', 'claim_practical_steps']) {
    const candidate = this.candidateRepo.findById(candidateId);
    if (!candidate) {
      throw new ValidationError(`Candidate not found: ${candidateId}`);
    }

    if (candidate.candidate_status === CANDIDATE_STATUS.HOLD || candidate.candidate_status === CANDIDATE_STATUS.SKIPPED) {
      throw new SourceVerificationError(`Cannot research candidate with status: ${candidate.candidate_status}`);
    }

    let sourceResult;
    try {
      sourceResult = await this.sourceAdapter.fetchResearch(candidate);
    } catch (err) {
      // Source unavailable or failed (RULE-005)
      const errorRecord = {
        research_id: generateId('res'),
        candidate_id: candidateId,
        source: { url: 'unavailable', accessed_at: new Date().toISOString() },
        evidence_items: [],
        verification_status: VERIFICATION_STATUS.UNAVAILABLE,
        risk_context: { error: err.message },
        conflicts: [],
        gaps: [{ gap: 'Source fetch failed', error: err.message }],
        reviewed_at: new Date().toISOString(),
      };
      this.researchRepo.create(errorRecord);

      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'WARN',
          event_type: 'RESEARCH_FAILED',
          stage: 'research',
          outcome: 'UNAVAILABLE',
          related_refs: { candidateId },
          safe_details: { error: err.message },
        });
      }

      throw new SourceVerificationError(`Research source unavailable: ${err.message}`, { candidateId });
    }

    // Evaluate evidence coverage against planned material claims (RULE-007, RULE-008)
    const supportedClaimRefs = new Set((sourceResult.evidence_items || []).map((e) => e.claim_ref));
    const unsupportedClaims = plannedClaims.filter((claim) => !supportedClaimRefs.has(claim));

    let status = sourceResult.verification_status || VERIFICATION_STATUS.SUFFICIENT;
    const gaps = [...(sourceResult.gaps || [])];

    if (unsupportedClaims.length > 0) {
      status = VERIFICATION_STATUS.INSUFFICIENT;
      gaps.push({
        unsupportedClaims,
        finding: `Missing traceable evidence for ${unsupportedClaims.length} planned material claim(s)`,
      });
    }

    if (sourceResult.conflicts && sourceResult.conflicts.length > 0) {
      status = VERIFICATION_STATUS.CONFLICTING;
    }

    const researchRecord = this.researchRepo.create({
      research_id: generateId('res'),
      candidate_id: candidateId,
      source: sourceResult.source,
      evidence_items: sourceResult.evidence_items || [],
      verification_status: status,
      risk_context: sourceResult.risk_context || { depth: 'standard' },
      conflicts: sourceResult.conflicts || [],
      gaps,
      reviewed_at: new Date().toISOString(),
    });

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: status === VERIFICATION_STATUS.SUFFICIENT ? 'INFO' : 'WARN',
        event_type: 'RESEARCH_RECORDED',
        stage: 'research',
        outcome: status,
        related_refs: { candidateId, researchId: researchRecord.research_id },
        safe_details: {
          verificationStatus: status,
          evidenceCount: researchRecord.evidence_items.length,
          gapCount: gaps.length,
        },
      });
    }

    return researchRecord;
  }
}
