/**
 * Quality Gate Evaluator
 * Executes mandatory checks and reduces findings to a gate decision (PASS, RETRY, HOLD)
 * References: RULE-019 to RULE-024, INV-009, INV-010
 */

import { GATE_DECISION, ATTEMPT_RULES } from '../../core/constants.js';
import { runSourceTraceabilityCheck } from './checks/sourceTraceabilityCheck.js';
import { runAccuracyConsistencyCheck } from './checks/accuracyConsistencyCheck.js';
import { runValueOriginalityCheck } from './checks/valueOriginalityCheck.js';
import { runHeadlinePolicyRiskCheck } from './checks/headlinePolicyRiskCheck.js';
import { runTechnicalReadinessCheck } from './checks/technicalReadinessCheck.js';

export class QualityGateEvaluator {
  constructor({ researchRepo, articleRepo }) {
    this.researchRepo = researchRepo;
    this.articleRepo = articleRepo;
  }

  evaluate({ version, options = {}, attemptCount = 1 }) {
    const checks = [
      runSourceTraceabilityCheck({
        version,
        researchRepo: this.researchRepo,
        options,
      }),
      runAccuracyConsistencyCheck({ version }),
      runValueOriginalityCheck({
        version,
        articleRepo: this.articleRepo,
      }),
      runHeadlinePolicyRiskCheck({ version }),
      runTechnicalReadinessCheck({ version }),
    ];

    // Decision Reducer (RULE-024)
    const mandatoryFailures = checks.filter((c) => c.mandatory && c.outcome !== 'PASS');
    let decision = GATE_DECISION.PASS;
    let findingSummary = 'All applicable mandatory checks passed successfully.';

    if (mandatoryFailures.length > 0) {
      const anyNonRepairable = mandatoryFailures.some((c) => c.repairable === false);
      const isExhausted = attemptCount >= ATTEMPT_RULES.MAX_ATTEMPTS;

      if (anyNonRepairable || isExhausted) {
        decision = GATE_DECISION.HOLD;
        findingSummary = isExhausted
          ? `Retry ceiling reached (${attemptCount}/${ATTEMPT_RULES.MAX_ATTEMPTS} attempts). Held: ${mandatoryFailures.map((f) => f.finding).join('; ')}`
          : `Non-repairable check failure: ${mandatoryFailures.map((f) => f.finding).join('; ')}`;
      } else {
        decision = GATE_DECISION.RETRY;
        findingSummary = `Repairable failures on ${mandatoryFailures.length} check(s): ${mandatoryFailures.map((f) => f.finding).join('; ')}`;
      }
    }

    return {
      checks,
      decision,
      findingSummary,
      mandatoryFailures,
    };
  }
}
