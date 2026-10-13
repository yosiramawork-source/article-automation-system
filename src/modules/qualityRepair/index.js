/**
 * MOD-005: Quality Gate & Bounded Repair
 * References: CONTRACT-005, CONTRACT-006, RULE-019 to RULE-032, INV-008, INV-009, INV-010
 */

/**
 * MOD-005: Quality Gate & Bounded Repair
 * Facade coordinating version evaluation, gate persistence, and editorial state transitions
 * References: CONTRACT-005, CONTRACT-006, RULE-019 to RULE-032, INV-008, INV-009, INV-010
 */

import { generateId } from '../../core/utils.js';
import { ValidationError } from '../../core/errors.js';
import { GATE_DECISION, EDITORIAL_STATUS } from '../../core/constants.js';
import { QualityGateEvaluator } from './qualityGateEvaluator.js';

export class QualityRepairManager {
  constructor({ gateRepo, articleRepo, researchRepo, candidateRepo, eventRepo, jobCoordinator }) {
    this.gateRepo = gateRepo;
    this.articleRepo = articleRepo;
    this.researchRepo = researchRepo;
    this.candidateRepo = candidateRepo;
    this.eventRepo = eventRepo;
    this.jobCoordinator = jobCoordinator;

    this.evaluator = new QualityGateEvaluator({
      researchRepo: this.researchRepo,
      articleRepo: this.articleRepo,
    });
  }

  evaluateVersion(versionId, options = {}) {
    const {
      checkSetVersion = 'v1',
      priorGateResultId = null,
      attemptCount = 1,
    } = options;

    const version = this.articleRepo.findVersionById(versionId);
    if (!version) {
      throw new ValidationError(`Article version not found: ${versionId}`);
    }

    const article = this.articleRepo.findArticleById(version.article_id);

    // Delegate check execution and decision reduction to QualityGateEvaluator
    const {
      checks,
      decision,
      findingSummary,
      mandatoryFailures,
    } = this.evaluator.evaluate({
      version,
      options,
      attemptCount,
    });

    // Persist gate result
    const gateResultId = generateId('gate');
    const gateResult = this.gateRepo.create({
      gate_result_id: gateResultId,
      article_version_id: versionId,
      gate_run_at: new Date().toISOString(),
      check_set_version: checkSetVersion,
      checks,
      decision,
      aggregate_score: decision === GATE_DECISION.PASS ? 100 : 50,
      finding_summary: findingSummary,
      prior_gate_result_id: priorGateResultId,
    });

    // Update editorial status based on gate decision
    if (article) {
      if (decision === GATE_DECISION.PASS) {
        this.articleRepo.updateEditorialStatus(article.article_id, EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION);
      } else if (decision === GATE_DECISION.RETRY) {
        this.articleRepo.updateEditorialStatus(article.article_id, EDITORIAL_STATUS.REVISION_REQUIRED);
      } else if (decision === GATE_DECISION.HOLD) {
        this.articleRepo.updateEditorialStatus(article.article_id, EDITORIAL_STATUS.HOLD);
      }
    }

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: decision === GATE_DECISION.PASS ? 'INFO' : (decision === GATE_DECISION.HOLD ? 'ERROR' : 'WARN'),
        event_type: 'QUALITY_GATE_EVALUATED',
        stage: 'quality_gate',
        outcome: decision,
        related_refs: {
          articleVersionId: versionId,
          gateResultId: gateResult.gate_result_id,
          articleId: version.article_id,
        },
        attempt: attemptCount,
        safe_details: {
          decision,
          findingSummary,
          mandatoryFailuresCount: mandatoryFailures.length,
        },
      });
    }

    return gateResult;
  }
}
