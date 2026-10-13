/**
 * Check 2: Accuracy & Internal Consistency (RULE-020, Prioritas 5)
 */

export function runAccuracyConsistencyCheck({ version }) {
  const titleLower = (version.title || '').toLowerCase();
  const bodyLower = (version.body || '').toLowerCase();

  const hasContradiction =
    (titleLower.includes('vs') || titleLower.includes('versus')) &&
    !bodyLower.includes('comparing') &&
    !bodyLower.includes('## comparison') &&
    !bodyLower.includes('## versus');

  const internalContradiction =
    (bodyLower.includes('is completely prohibited') && bodyLower.includes('is strictly required')) ||
    (bodyLower.includes('always impossible') && bodyLower.includes('always possible'));

  if (hasContradiction) {
    return {
      name: 'accuracy_consistency',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Title promises comparison but body does not contain comparison elements',
      repairable: true,
      repair_guidance: 'Align body sections with comparative claims made in title',
    };
  }

  if (internalContradiction) {
    return {
      name: 'accuracy_consistency',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Direct contradictory claims detected within body content',
      repairable: true,
      repair_guidance: 'Resolve contradictory statements in draft body',
    };
  }

  return {
    name: 'accuracy_consistency',
    mandatory: true,
    outcome: 'PASS',
    evidence_refs: [],
    finding: 'Automated heuristic found no internal inconsistencies or material contradictions',
    repairable: false,
  };
}
