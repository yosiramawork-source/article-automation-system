/**
 * Check 1: Source Traceability & Claim Support (RULE-019, Prioritas 5)
 */

export function runSourceTraceabilityCheck({ version, researchRepo, options = {} }) {
  const researchRecords = (version.research_refs || [])
    .map((id) => researchRepo.findById(id))
    .filter(Boolean);

  const hasSufficientEvidence =
    researchRecords.length > 0 &&
    researchRecords.some((r) => r.verification_status === 'SUFFICIENT');

  // In live mode, verify that no fixture or dummy domains are used
  const isLiveMode = Boolean(options.executionMode === 'LIVE' || options.liveMode);
  let fixtureInLive = false;
  let invalidUrlDetected = false;
  let missingEvidenceItems = false;

  for (const r of researchRecords) {
    const srcUrl = r.source?.url || '';
    if (
      isLiveMode &&
      (srcUrl.includes('example.org') ||
        srcUrl.includes('example.com') ||
        srcUrl.includes('placeholder') ||
        r.source?.kind === 'FIXTURE')
    ) {
      fixtureInLive = true;
    }
    if (!srcUrl.startsWith('http://') && !srcUrl.startsWith('https://')) {
      invalidUrlDetected = true;
    }
    if (!Array.isArray(r.evidence_items) || r.evidence_items.length === 0) {
      missingEvidenceItems = true;
    }
  }

  if (fixtureInLive) {
    return {
      name: 'source_traceability',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: version.research_refs,
      finding: 'Fixture or placeholder research source detected in LIVE execution mode',
      repairable: false,
      repair_guidance: 'Live mode requires authentic verifiable research evidence from valid domains',
    };
  }

  if (invalidUrlDetected) {
    return {
      name: 'source_traceability',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: version.research_refs,
      finding: 'Citation URL is malformed or not a valid web URL',
      repairable: true,
      repair_guidance: 'Supply valid http/https canonical source URLs',
    };
  }

  const hasConflictingEvidence = researchRecords.some(
    (r) => r.verification_status === 'CONFLICTING' || (Array.isArray(r.conflicts) && r.conflicts.length > 0)
  );

  if (hasConflictingEvidence) {
    return {
      name: 'source_traceability',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: version.research_refs,
      finding: 'Conflicting or contradictory evidence detected across research sources',
      repairable: true,
      repair_guidance: 'Reconcile conflicting claims or update draft to reflect factual consensus',
    };
  }

  if (missingEvidenceItems || !hasSufficientEvidence) {
    return {
      name: 'source_traceability',
      mandatory: true,
      outcome: 'FAIL',
      evidence_refs: version.research_refs,
      finding: 'No sufficient traceable research records with evidence items supporting claims',
      repairable: true,
      repair_guidance: 'Perform additional source research and link valid evidence items for claims',
    };
  }

  return {
    name: 'source_traceability',
    mandatory: true,
    outcome: 'PASS',
    evidence_refs: version.research_refs,
    finding: 'Heuristic check passed: Material claims supported by traceable research records and evidence items',
    repairable: false,
  };
}
