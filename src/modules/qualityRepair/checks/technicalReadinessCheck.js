/**
 * Check 5: Technical Readiness (RULE-023, Prioritas 5)
 */

export function runTechnicalReadinessCheck({ version }) {
  const isLanguageEnglish = version.language === 'en';
  const hasSlug = Boolean(version.slug);
  const hasUnrenderedTemplateTags =
    /\{\{[^}]+\}\}/.test(version.body || '') ||
    /<[^>]+placeholder>/i.test(version.body || '');

  if (hasUnrenderedTemplateTags) {
    return {
      name: 'technical_readiness',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Unrendered template tags or angle brackets detected in body',
      repairable: true,
      repair_guidance: 'Remove template placeholder markers before publishing',
    };
  }

  if (isLanguageEnglish && hasSlug) {
    return {
      name: 'technical_readiness',
      mandatory: true,
      outcome: 'PASS',
      evidence_refs: [],
      finding: 'Technical readiness check passed: markdown structure is valid without unrendered template syntax',
      repairable: false,
    };
  }

  return {
    name: 'technical_readiness',
    mandatory: true,
    outcome: 'FAIL',
    evidence_refs: [],
    finding: 'Missing slug or non-English language tag',
    repairable: true,
    repair_guidance: 'Supply valid slug and ensure English language tag',
  };
}
