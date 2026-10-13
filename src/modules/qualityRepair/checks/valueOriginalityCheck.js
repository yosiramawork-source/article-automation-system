/**
 * Check 3: Reader Value & Originality (RULE-021, Prioritas 5)
 */

export function runValueOriginalityCheck({ version, articleRepo }) {
  const bodyLower = (version.body || '').toLowerCase();
  const bodyLength = (version.body || '').trim().length;
  const hasStructure = bodyLower.includes('introduction') || bodyLower.includes('##');

  // Detect repetitive filler sentences (e.g. same sentence repeated 3+ times)
  const sentences = (version.body || '')
    .split(/[.!?]\s+/)
    .map((s) => s.replace(/^[#\s]+/, '').replace(/[.!?,;:\s]+$/, '').trim().toLowerCase())
    .filter((s) => s.length > 20);

  const sentenceCounts = new Map();
  let excessiveRepetition = false;
  for (const s of sentences) {
    const count = (sentenceCounts.get(s) || 0) + 1;
    sentenceCounts.set(s, count);
    if (count >= 3) {
      excessiveRepetition = true;
      break;
    }
  }

  // Detect raw placeholder filler
  const hasFillerText =
    bodyLower.includes('lorem ipsum') ||
    bodyLower.includes('[insert content here]') ||
    bodyLower.includes('[todo: write');

  // Check against other existing articles for duplicate content fingerprint via repository
  const otherVersions = typeof articleRepo.findVersionsByFingerprintExcludingArticle === 'function'
    ? articleRepo.findVersionsByFingerprintExcludingArticle(version.content_fingerprint, version.article_id)
    : [];

  if (otherVersions.length > 0) {
    return {
      name: 'value_originality',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: `Duplicate content fingerprint matches existing article ${otherVersions[0].article_id}`,
      repairable: true,
      repair_guidance: 'Differentiate content and add unique synthesis',
    };
  }

  if (hasFillerText) {
    return {
      name: 'value_originality',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Draft contains lorem ipsum or unrendered placeholder text',
      repairable: true,
      repair_guidance: 'Replace filler text with substantive factual analysis',
    };
  }

  if (excessiveRepetition) {
    return {
      name: 'value_originality',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Draft contains repetitive sentences and low-information filler',
      repairable: true,
      repair_guidance: 'Eliminate repetitive statements and add diverse insights',
    };
  }

  if (bodyLength < 100 || !hasStructure) {
    return {
      name: 'value_originality',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: [],
      finding: 'Draft lacks substantial reader value, structure, or minimum length',
      repairable: true,
      repair_guidance: 'Expand draft with structured sections and actionable advice',
    };
  }

  return {
    name: 'value_originality',
    mandatory: true,
    outcome: 'PASS',
    evidence_refs: [],
    finding: 'Heuristic evaluation indicates draft provides structured sections, sufficient length, and no repetitive filler',
    repairable: false,
  };
}
