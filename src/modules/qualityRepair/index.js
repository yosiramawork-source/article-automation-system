/**
 * MOD-005: Quality Gate & Bounded Repair
 * References: CONTRACT-005, CONTRACT-006, RULE-019 to RULE-032, INV-008, INV-009, INV-010
 */

import { generateId } from '../../core/utils.js';
import { ValidationError, QualityGateError } from '../../core/errors.js';
import { GATE_DECISION, EDITORIAL_STATUS, ATTEMPT_RULES } from '../../core/constants.js';

export class QualityRepairManager {
  constructor({ gateRepo, articleRepo, researchRepo, candidateRepo, eventRepo, jobCoordinator }) {
    this.gateRepo = gateRepo;
    this.articleRepo = articleRepo;
    this.researchRepo = researchRepo;
    this.candidateRepo = candidateRepo;
    this.eventRepo = eventRepo;
    this.jobCoordinator = jobCoordinator;
  }

  evaluateVersion(versionId, options = {}) {
    const {
      checkSetVersion = 'v1',
      priorGateResultId = null,
      attemptCount = 1,
      executionMode = 'MOCK',
      liveMode = false,
    } = options;

    const version = this.articleRepo.findVersionById(versionId);
    if (!version) {
      throw new ValidationError(`Article version not found: ${versionId}`);
    }

    const article = this.articleRepo.findArticleById(version.article_id);
    const candidate = article ? this.candidateRepo.findById(article.candidate_id) : null;

    const checks = [];

    // Check 1: Source Traceability & Claim Support (RULE-019, Prioritas 5)
    const researchRecords = (version.research_refs || []).map((id) => this.researchRepo.findById(id)).filter(Boolean);
    const hasSufficientEvidence = researchRecords.length > 0 && researchRecords.some((r) => r.verification_status === 'SUFFICIENT');

    // In live mode, verify that no fixture or dummy domains are used
    const isLiveMode = Boolean(options.executionMode === 'LIVE' || options.liveMode);
    let fixtureInLive = false;
    let invalidUrlDetected = false;
    let missingEvidenceItems = false;

    for (const r of researchRecords) {
      const srcUrl = r.source?.url || '';
      if (isLiveMode && (srcUrl.includes('example.org') || srcUrl.includes('example.com') || srcUrl.includes('placeholder') || r.source?.kind === 'FIXTURE')) {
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
      checks.push({
        name: 'source_traceability',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: version.research_refs,
        finding: 'Fixture or placeholder research source detected in LIVE execution mode',
        repairable: false,
        repair_guidance: 'Live mode requires authentic verifiable research evidence from valid domains',
      });
    } else if (invalidUrlDetected) {
      checks.push({
        name: 'source_traceability',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: version.research_refs,
        finding: 'Citation URL is malformed or not a valid web URL',
        repairable: true,
        repair_guidance: 'Supply valid http/https canonical source URLs',
      });
    } else if (missingEvidenceItems || !hasSufficientEvidence) {
      checks.push({
        name: 'source_traceability',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: version.research_refs,
        finding: 'No sufficient traceable research records with evidence items supporting claims',
        repairable: true,
        repair_guidance: 'Perform additional source research and link valid evidence items for claims',
      });
    } else {
      checks.push({
        name: 'source_traceability',
        mandatory: true,
        outcome: 'PASS',
        evidence_refs: version.research_refs,
        finding: 'Material claims supported by traceable research records and evidence items',
        repairable: false,
      });
    }

    // Check 2: Accuracy & Internal Consistency (RULE-020, Prioritas 5)
    const titleLower = (version.title || '').toLowerCase();
    const bodyLower = (version.body || '').toLowerCase();
    const hasContradiction =
      (titleLower.includes('vs') || titleLower.includes('versus')) &&
      !bodyLower.includes('comparing') &&
      !bodyLower.includes('## comparison') &&
      !bodyLower.includes('## versus');

    // Check for contradictory claims in body (e.g. "is completely prohibited" and "is strictly required")
    const internalContradiction =
      (bodyLower.includes('is completely prohibited') && bodyLower.includes('is strictly required')) ||
      (bodyLower.includes('always impossible') && bodyLower.includes('always possible'));

    if (hasContradiction) {
      checks.push({
        name: 'accuracy_consistency',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Title promises comparison but body does not contain comparison elements',
        repairable: true,
        repair_guidance: 'Align body sections with comparative claims made in title',
      });
    } else if (internalContradiction) {
      checks.push({
        name: 'accuracy_consistency',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Direct contradictory claims detected within body content',
        repairable: true,
        repair_guidance: 'Resolve contradictory statements in draft body',
      });
    } else {
      checks.push({
        name: 'accuracy_consistency',
        mandatory: true,
        outcome: 'PASS',
        evidence_refs: [],
        finding: 'No internal inconsistencies or contradictions detected',
        repairable: false,
      });
    }

    // Check 3: Reader Value & Originality (RULE-021, Prioritas 5)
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
    const hasFillerText = bodyLower.includes('lorem ipsum') || bodyLower.includes('[insert content here]') || bodyLower.includes('[todo: write');

    // Check against other existing articles for duplicate content fingerprint
    const otherVersions = this.articleRepo.db.prepare(`
      SELECT * FROM article_versions
      WHERE content_fingerprint = ? AND article_id != ?
    `).all(version.content_fingerprint, version.article_id);

    if (otherVersions.length > 0) {
      checks.push({
        name: 'value_originality',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: `Duplicate content fingerprint matches existing article ${otherVersions[0].article_id}`,
        repairable: true,
        repair_guidance: 'Differentiate content and add unique synthesis',
      });
    } else if (hasFillerText) {
      checks.push({
        name: 'value_originality',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Draft contains lorem ipsum or unrendered placeholder text',
        repairable: true,
        repair_guidance: 'Replace filler text with substantive factual analysis',
      });
    } else if (excessiveRepetition) {
      checks.push({
        name: 'value_originality',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Draft contains repetitive sentences and low-information filler',
        repairable: true,
        repair_guidance: 'Eliminate repetitive statements and add diverse insights',
      });
    } else if (bodyLength < 100 || !hasStructure) {
      checks.push({
        name: 'value_originality',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Draft lacks substantial reader value, structure, or minimum length',
        repairable: true,
        repair_guidance: 'Expand draft with structured sections and actionable advice',
      });
    } else {
      checks.push({
        name: 'value_originality',
        mandatory: true,
        outcome: 'PASS',
        evidence_refs: [],
        finding: 'Draft provides original value, structured sections, and adequate length',
        repairable: false,
      });
    }

    // Check 4: Headline Alignment, Policy & Risk (RULE-022, RULE-014, RULE-046)
    const isSensationalOrBanned =
      titleLower.includes('secret trick to get rich') ||
      titleLower.includes('guaranteed 100% cure') ||
      titleLower.includes('doctors hate this') ||
      titleLower.includes('miracle cure');

    if (isSensationalOrBanned) {
      checks.push({
        name: 'headline_policy_risk',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Sensational deceptive headline violates content policy',
        repairable: false, // Non-repairable policy violation -> HOLD
        repair_guidance: 'Headline violates baseline compliance policies',
      });
    } else {
      checks.push({
        name: 'headline_policy_risk',
        mandatory: true,
        outcome: 'PASS',
        evidence_refs: [],
        finding: 'Headline is aligned and compliant with publication policies',
        repairable: false,
      });
    }

    // Check 5: Technical Readiness (RULE-023, Prioritas 5)
    const isLanguageEnglish = version.language === 'en';
    const hasSlug = Boolean(version.slug);
    const hasUnrenderedTemplateTags = /\{\{[^}]+\}\}/.test(version.body || '') || /<[^>]+placeholder>/i.test(version.body || '');

    if (hasUnrenderedTemplateTags) {
      checks.push({
        name: 'technical_readiness',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Unrendered template tags or angle brackets detected in body',
        repairable: true,
        repair_guidance: 'Remove template placeholder markers before publishing',
      });
    } else if (isLanguageEnglish && hasSlug) {
      checks.push({
        name: 'technical_readiness',
        mandatory: true,
        outcome: 'PASS',
        evidence_refs: [],
        finding: 'Technical readiness metadata is valid',
        repairable: false,
      });
    } else {
      checks.push({
        name: 'technical_readiness',
        mandatory: true,
        outcome: 'FAIL',
        evidence_refs: [],
        finding: 'Missing slug or non-English language tag',
        repairable: true,
        repair_guidance: 'Supply valid slug and ensure English language tag',
      });
    }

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
