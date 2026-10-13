import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { CandidateIntake } from '../../src/modules/candidateIntake/index.js';
import { OpportunityRanking } from '../../src/modules/ranking/index.js';
import { CANDIDATE_STATUS } from '../../src/core/constants.js';

test('CandidateIntake: Normalizes topic and creates distinct candidate', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const eventRepo = new EventRepository(db);
  const intake = new CandidateIntake({ candidateRepo, eventRepo });

  const c1 = intake.intake({
    topic: 'How to Choose a Home Air Monitor?',
    category: 'Home Improvement',
    discovery: { origin: 'search_trends', context: 'rising interest' },
    opportunityInputs: { search_intent: 'high', competition: 'low' },
  });

  assert.strictEqual(c1.candidate_status, CANDIDATE_STATUS.DISCOVERED);
  assert.strictEqual(c1.dedupe_key, 'how-to-choose-a-home-air-monitor');
});

test('CandidateIntake & RULE-002: Detects duplicate candidate and records relation as SKIPPED', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const eventRepo = new EventRepository(db);
  const intake = new CandidateIntake({ candidateRepo, eventRepo });

  const c1 = intake.intake({
    topic: 'How to Choose a Home Air Monitor',
    discovery: { origin: 'source_a' },
  });

  // Second candidate with punctuation/casing variations
  const c2 = intake.intake({
    topic: 'how to choose a home air-monitor???',
    discovery: { origin: 'source_b' },
  });

  assert.strictEqual(c2.candidate_status, CANDIDATE_STATUS.SKIPPED);
  assert.strictEqual(c2.related_candidate_ids[0], c1.candidate_id);
  assert.ok(c2.decision_reason.includes(`Duplicate equivalent`));
});

test('OpportunityRanking & RULE-003: Pure ranking orders deterministically and records missing signals', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const eventRepo = new EventRepository(db);
  const intake = new CandidateIntake({ candidateRepo, eventRepo });
  const ranking = new OpportunityRanking({ candidateRepo, eventRepo });

  const cLow = intake.intake({
    topic: 'Low Opportunity Topic',
    discovery: { origin: 'manual' },
    opportunityInputs: { search_intent: 'low', competition: 'high' },
  });

  const cHigh = intake.intake({
    topic: 'High Opportunity Topic',
    discovery: { origin: 'manual' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 15 },
  });

  const ranked = ranking.evaluateAndRank([cLow, cHigh]);
  assert.strictEqual(ranked.length, 2);
  // High opportunity topic must be rank #1
  assert.strictEqual(ranked[0].candidate_id, cHigh.candidate_id);
  assert.strictEqual(ranked[0].ranking.rank_position, 1);
  assert.strictEqual(ranked[1].ranking.rank_position, 2);

  // Missing signals recorded truthfully
  assert.ok(ranked[0].ranking.missing_signals.includes('value_add'));
});

test('OpportunityRanking & RULE-004: Selects next eligible candidate when top-ranked is in HOLD', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const eventRepo = new EventRepository(db);
  const intake = new CandidateIntake({ candidateRepo, eventRepo });
  const ranking = new OpportunityRanking({ candidateRepo, eventRepo });

  const c1 = intake.intake({
    topic: 'Topic One Top Ranked',
    discovery: { origin: 'manual' },
    opportunityInputs: { search_intent: 'high', competition: 'low' },
  });

  const c2 = intake.intake({
    topic: 'Topic Two Second Ranked',
    discovery: { origin: 'manual' },
    opportunityInputs: { search_intent: 'medium', competition: 'medium' },
  });

  ranking.evaluateAndRank([c1, c2]);

  // Suppose Top-ranked candidate c1 is placed on HOLD due to policy/eligibility
  candidateRepo.updateStatus(c1.candidate_id, CANDIDATE_STATUS.HOLD, 'Legal/policy review required');

  // Selection must bypass c1 and select c2!
  const selected = ranking.selectNextEligibleCandidate();
  assert.ok(selected, 'An eligible candidate must be selected');
  assert.strictEqual(selected.candidate_id, c2.candidate_id);
  assert.strictEqual(selected.candidate_status, CANDIDATE_STATUS.SELECTED);
});

test('OpportunityRanking & Prioritas 1: Explicit selection scope isolates current batch from historical database candidates', () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const eventRepo = new EventRepository(db);
  const intake = new CandidateIntake({ candidateRepo, eventRepo });
  const ranking = new OpportunityRanking({ candidateRepo, eventRepo });

  // 1. Historical candidate sitting in DB from yesterday with high rank
  const oldCandidate = intake.intake({
    topic: 'Historical Old Topic',
    discovery: { origin: 'manual' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 20 },
  });
  ranking.evaluateAndRank([oldCandidate]);

  // 2. New candidate from current run with medium rank
  const newCandidate = intake.intake({
    topic: 'New Current Run Topic',
    discovery: { origin: 'manual' },
    opportunityInputs: { search_intent: 'medium', competition: 'medium', demand: 10 },
  });
  ranking.evaluateAndRank([newCandidate]);

  // When selection is scoped to [newCandidate.candidate_id], it MUST NOT select oldCandidate!
  const scopedSelected = ranking.selectNextEligibleCandidate([newCandidate.candidate_id]);
  assert.ok(scopedSelected);
  assert.strictEqual(scopedSelected.candidate_id, newCandidate.candidate_id);
  assert.strictEqual(scopedSelected.candidate_status, CANDIDATE_STATUS.SELECTED);
});

