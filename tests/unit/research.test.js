import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ResearchRepository } from '../../src/storage/repositories/researchRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { ResearchSourceAdapter } from '../../src/modules/adapters/sourceAdapter.js';
import { ResearchManager } from '../../src/modules/research/index.js';
import { VERIFICATION_STATUS, CANDIDATE_STATUS } from '../../src/core/constants.js';

test('ResearchManager & RULE-007: Records SUFFICIENT evidence for supported claims', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const researchRepo = new ResearchRepository(db);
  const eventRepo = new EventRepository(db);
  const sourceAdapter = new ResearchSourceAdapter();
  const manager = new ResearchManager({ researchRepo, candidateRepo, eventRepo, sourceAdapter });

  const cand = candidateRepo.create({
    candidate_id: 'c_res_1',
    topic: 'Energy Efficient Heat Pumps',
    dedupe_key: 'energy-efficient-heat-pumps',
    candidate_status: CANDIDATE_STATUS.SELECTED,
  });

  const record = await manager.performResearch(cand.candidate_id, ['claim_core_benefit', 'claim_practical_steps']);
  assert.strictEqual(record.verification_status, VERIFICATION_STATUS.SUFFICIENT);
  assert.strictEqual(record.candidate_id, cand.candidate_id);
  assert.strictEqual(record.evidence_items.length, 2);
  assert.strictEqual(record.gaps.length, 0);
});

test('ResearchManager & RULE-007: Identifies missing claim support as INSUFFICIENT', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const researchRepo = new ResearchRepository(db);
  const eventRepo = new EventRepository(db);
  const sourceAdapter = new ResearchSourceAdapter();
  const manager = new ResearchManager({ researchRepo, candidateRepo, eventRepo, sourceAdapter });

  const cand = candidateRepo.create({
    candidate_id: 'c_res_2',
    topic: 'Solar Inverter Lifespan',
    dedupe_key: 'solar-inverter-lifespan',
    candidate_status: CANDIDATE_STATUS.SELECTED,
  });

  // Demand a claim that is NOT present in the adapter fixture
  const record = await manager.performResearch(cand.candidate_id, ['claim_unsupported_warranty_period']);
  assert.strictEqual(record.verification_status, VERIFICATION_STATUS.INSUFFICIENT);
  assert.strictEqual(record.gaps.length, 1);
  assert.ok(record.gaps[0].unsupportedClaims.includes('claim_unsupported_warranty_period'));
});

test('ResearchManager & RULE-005: Handles source failure by recording UNAVAILABLE status', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const researchRepo = new ResearchRepository(db);
  const eventRepo = new EventRepository(db);
  const sourceAdapter = new ResearchSourceAdapter();

  // Mock a failing fetch
  sourceAdapter.fetchResearch = async () => {
    throw new Error('Connection timeout to source API');
  };

  const manager = new ResearchManager({ researchRepo, candidateRepo, eventRepo, sourceAdapter });

  const cand = candidateRepo.create({
    candidate_id: 'c_res_3',
    topic: 'Geothermal Cooling Basics',
    dedupe_key: 'geothermal-cooling-basics',
    candidate_status: CANDIDATE_STATUS.SELECTED,
  });

  await assert.rejects(async () => {
    await manager.performResearch(cand.candidate_id);
  }, /Research source unavailable/);

  const records = researchRepo.findByCandidateId(cand.candidate_id);
  assert.strictEqual(records.length, 1);
  assert.strictEqual(records[0].verification_status, VERIFICATION_STATUS.UNAVAILABLE);
});
