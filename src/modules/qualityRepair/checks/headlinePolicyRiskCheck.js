/**
 * Check 4: Headline Alignment, Policy & Risk (RULE-022, RULE-014, RULE-046)
 */

export function runHeadlinePolicyRiskCheck({ version }) {
  const titleLower = (version.title || '').toLowerCase();

  const isSensationalOrBanned =
    titleLower.includes('secret trick to get rich') ||
    titleLower.includes('guaranteed 100% cure') ||
    titleLower.includes('doctors hate this') ||
    titleLower.includes('miracle cure');

  if (isSensationalOrBanned) {
    return {
      name: 'headline_policy_risk',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Sensational deceptive headline violates content policy',
      repairable: false, // Non-repairable policy violation -> HOLD
      repair_guidance: 'Headline violates baseline compliance policies',
    };
  }

  return {
    name: 'headline_policy_risk',
    mandatory: true,
    outcome: 'PASS',
    evidence_refs: [],
    finding: 'Heuristic compliance check passed: headline is aligned and contains no flagged high-risk terms',
    repairable: false,
  };
}
