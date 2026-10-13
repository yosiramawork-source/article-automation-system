import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { ResearchRepository } from '../../src/storage/repositories/researchRepo.js';
import { GateRepository } from '../../src/storage/repositories/gateRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { QualityRepairManager } from '../../src/modules/qualityRepair/index.js';
import { GATE_DECISION, EDITORIAL_STATUS } from '../../src/core/constants.js';

test('QualityRepairManager: Returns PASS when all 5 mandatory checks pass', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const eventRepo = new EventRepository(db);
  const manager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_qg_1',
    topic: 'Heat Pump Buying Guide',
    dedupe_key: 'heat-pump-buying-guide',
  });

  const res = researchRepo.create({
    research_id: 'res_qg_1',
    candidate_id: 'c_qg_1',
    source: { url: 'https://example.com' },
    evidence_items: [{ claim_ref: 'c1', support: 'verified' }],
    verification_status: 'SUFFICIENT',
  });

  const art = articleRepo.createArticle({ article_id: 'a_qg_1', candidate_id: 'c_qg_1' });
  const ver = articleRepo.createVersion({
    article_version_id: 'v_qg_1',
    article_id: 'a_qg_1',
    title: 'Heat Pump Buying Guide: Everything You Need to Know',
    slug: 'heat-pump-buying-guide',
    body: '## Introduction\nHere is a complete and structured guide on heat pumps with verifiable benchmarks.\n\n## Recommendations\nChoose cold climate models for northern regions.\n\n## Conclusion\nSave money and stay warm.',
    research_refs: [res.research_id],
    language: 'en',
  });

  const gateResult = manager.evaluateVersion(ver.article_version_id);
  assert.strictEqual(gateResult.decision, GATE_DECISION.PASS);
  assert.strictEqual(gateResult.checks.length, 5);

  const updatedArt = articleRepo.findArticleById(art.article_id);
  assert.strictEqual(updatedArt.editorial_status, EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION);
});

test('QualityRepairManager & RULE-019: Missing evidence yields RETRY when attempts remain', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const eventRepo = new EventRepository(db);
  const manager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
  });

  candidateRepo.create({ candidate_id: 'c_qg_2', topic: 'Topic 2', dedupe_key: 'topic-2' });
  articleRepo.createArticle({ article_id: 'a_qg_2', candidate_id: 'c_qg_2' });
  const ver = articleRepo.createVersion({
    article_version_id: 'v_qg_2',
    article_id: 'a_qg_2',
    title: 'Valid Title Here',
    slug: 'valid-title',
    body: '## Introduction\nValid long body text with good sections.\n\n## Steps\nStep 1.\n\n## Summary\nDone.',
    research_refs: [], // No research refs!
  });

  const gateResult = manager.evaluateVersion(ver.article_version_id, { attemptCount: 1 });
  assert.strictEqual(gateResult.decision, GATE_DECISION.RETRY);

  const updatedArt = articleRepo.findArticleById('a_qg_2');
  assert.strictEqual(updatedArt.editorial_status, EDITORIAL_STATUS.REVISION_REQUIRED);
});

test('QualityRepairManager & RULE-022: Deceptive policy failure results in immediate HOLD', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const eventRepo = new EventRepository(db);
  const manager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
  });

  candidateRepo.create({ candidate_id: 'c_qg_3', topic: 'Policy Risk', dedupe_key: 'policy-risk' });
  articleRepo.createArticle({ article_id: 'a_qg_3', candidate_id: 'c_qg_3' });
  const ver = articleRepo.createVersion({
    article_version_id: 'v_qg_3',
    article_id: 'a_qg_3',
    title: 'Secret Trick to Get Rich Overnight without Effort',
    slug: 'get-rich',
    body: '## Introduction\nBody text with scam contents.',
    research_refs: [],
  });

  const gateResult = manager.evaluateVersion(ver.article_version_id, { attemptCount: 1 });
  assert.strictEqual(gateResult.decision, GATE_DECISION.HOLD);

  const updatedArt = articleRepo.findArticleById('a_qg_3');
  assert.strictEqual(updatedArt.editorial_status, EDITORIAL_STATUS.HOLD);
});

test('QualityRepairManager & INV-010: Failure at attempt 4 results in HOLD, no further retry', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const eventRepo = new EventRepository(db);
  const manager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
  });

  candidateRepo.create({ candidate_id: 'c_qg_4', topic: 'Topic 4', dedupe_key: 'topic-4' });
  articleRepo.createArticle({ article_id: 'a_qg_4', candidate_id: 'c_qg_4' });
  const ver = articleRepo.createVersion({
    article_version_id: 'v_qg_4',
    article_id: 'a_qg_4',
    title: 'Title 4',
    slug: 'title-4',
    body: '## Introduction\nBody without research references.',
    research_refs: [],
  });

  // Evaluate at attempt count 4 (the final allowed attempt)
  const gateResult = manager.evaluateVersion(ver.article_version_id, { attemptCount: 4 });
  assert.strictEqual(gateResult.decision, GATE_DECISION.HOLD);
  assert.ok(gateResult.finding_summary.includes('Retry ceiling reached'));
});

test('QualityRepairManager & Prioritas 5: Adversarial checks reject repetitive filler and unrendered templates', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const eventRepo = new EventRepository(db);
  const manager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
  });

  candidateRepo.create({ candidate_id: 'c_adv_1', topic: 'Adversarial Topic', dedupe_key: 'adv-topic' });
  articleRepo.createArticle({ article_id: 'a_adv_1', candidate_id: 'c_adv_1' });

  // 1. Unrendered template tags
  const verTags = articleRepo.createVersion({
    article_version_id: 'v_adv_tags',
    article_id: 'a_adv_1',
    title: 'Adversarial Template Tag Test',
    slug: 'adv-template-tag',
    body: '## Introduction\nThis article has an unrendered {{user_variable_tag}} inside the text.',
    research_refs: [],
  });
  const resTags = manager.evaluateVersion(verTags.article_version_id);
  const checkTech = resTags.checks.find((c) => c.name === 'technical_readiness');
  assert.strictEqual(checkTech.outcome, 'FAIL');
  assert.ok(checkTech.finding.includes('template tags'));

  // 2. Repetitive filler sentences
  const repeatedSentence = 'This is an excessively repeated sentence used to inflate word count.';
  const verFiller = articleRepo.createVersion({
    article_version_id: 'v_adv_filler',
    article_id: 'a_adv_1',
    title: 'Adversarial Filler Repetition Test',
    slug: 'adv-filler-repetition',
    body: `## Introduction\n${repeatedSentence} ${repeatedSentence} ${repeatedSentence} ${repeatedSentence}`,
    research_refs: [],
  });
  const resFiller = manager.evaluateVersion(verFiller.article_version_id);
  const checkValue = resFiller.checks.find((c) => c.name === 'value_originality');
  assert.strictEqual(checkValue.outcome, 'FAIL');
  assert.ok(checkValue.finding.includes('repetitive'));

  // 3. Fixture source in LIVE execution mode must be rejected immediately
  const fixtureResearch = researchRepo.create({
    research_id: 'r_adv_fixture',
    candidate_id: 'c_adv_1',
    source: { url: 'https://example.org/fixture', title: 'Fake', kind: 'FIXTURE' },
    evidence_items: [{ claim_ref: 'claim_1', support: 'valid' }],
    verification_status: 'SUFFICIENT',
  });
  const verLiveFixture = articleRepo.createVersion({
    article_version_id: 'v_adv_live_fixture',
    article_id: 'a_adv_1',
    title: 'Live Mode Fixture Rejection Test',
    slug: 'live-mode-fixture-rejection',
    body: '## Introduction\nValid substantive text describing our topic findings in great detail.\n## Details\nFurther information.\n## Conclusion\nEnd.',
    research_refs: [fixtureResearch.research_id],
  });
  const resLive = manager.evaluateVersion(verLiveFixture.article_version_id, { executionMode: 'LIVE' });
  const checkSrc = resLive.checks.find((c) => c.name === 'source_traceability');
  assert.strictEqual(checkSrc.outcome, 'FAIL');
  assert.strictEqual(checkSrc.repairable, false);
  assert.strictEqual(resLive.decision, GATE_DECISION.HOLD);
});

test('QualityRepairManager: Conflicting research evidence fails source_traceability check', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const researchRepo = new ResearchRepository(db);
  const gateRepo = new GateRepository(db);
  const eventRepo = new EventRepository(db);
  const manager = new QualityRepairManager({
    gateRepo,
    articleRepo,
    researchRepo,
    candidateRepo,
    eventRepo,
  });

  candidateRepo.create({ candidate_id: 'c_conflict', topic: 'Heat Pump COP', dedupe_key: 'hp-cop' });
  articleRepo.createArticle({ article_id: 'a_conflict', candidate_id: 'c_conflict' });

  const conflictResearch = researchRepo.create({
    research_id: 'r_conflict',
    candidate_id: 'c_conflict',
    source: { url: 'https://reliable-source.org/study' },
    evidence_items: [{ claim_ref: 'claim_1', support: 'data' }],
    verification_status: 'CONFLICTING',
    conflicts: ['Study A claims 3.5 COP while Study B claims 1.8 COP under identical conditions'],
  });

  const ver = articleRepo.createVersion({
    article_version_id: 'v_conflict',
    article_id: 'a_conflict',
    title: 'Heat Pump COP Analysis',
    slug: 'heat-pump-cop',
    body: '## Introduction\nDetailed substantive article text.\n## Section\nFurther discussion.\n## Conclusion\nEnd.',
    research_refs: [conflictResearch.research_id],
  });

  const res = manager.evaluateVersion(ver.article_version_id);
  const checkSrc = res.checks.find((c) => c.name === 'source_traceability');
  assert.strictEqual(checkSrc.outcome, 'FAIL');
  assert.ok(checkSrc.finding.includes('Conflicting'));
});

