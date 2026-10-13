import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { CostRepository } from '../../src/storage/repositories/costRepo.js';
import { GeneratorAdapter } from '../../src/modules/adapters/generatorAdapter.js';
import { ArticleWorkspace } from '../../src/modules/articleWorkspace/index.js';
import { GenerationError } from '../../src/core/errors.js';
import { EDITORIAL_STATUS, CANDIDATE_STATUS } from '../../src/core/constants.js';

test('ArticleWorkspace & RULE-016: Generates valid draft version with content fingerprint and research links', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const eventRepo = new EventRepository(db);
  const costRepo = new CostRepository(db);
  const generatorAdapter = new GeneratorAdapter();
  const workspace = new ArticleWorkspace({
    articleRepo,
    candidateRepo,
    eventRepo,
    costRepo,
    generatorAdapter,
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_art_1',
    topic: 'How to Install Solar Panels Safely',
    dedupe_key: 'how-to-install-solar-panels-safely',
    candidate_status: CANDIDATE_STATUS.SELECTED,
  });

  const { article, version } = await workspace.createInitialDraft(cand.candidate_id, [{ research_id: 'res_mock_1' }]);

  assert.strictEqual(article.editorial_status, EDITORIAL_STATUS.READY_FOR_GATE);
  assert.strictEqual(version.version_number, 1);
  assert.ok(version.content_fingerprint);
  assert.strictEqual(version.research_refs[0], 'res_mock_1');

  // Verify usage cost recorded
  const costs = costRepo.findAll();
  assert.strictEqual(costs.length, 1);
  assert.strictEqual(costs[0].operation_type, 'article_generation');
});

test('ArticleWorkspace & RULE-016: Rejects truncated or empty generation output', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const eventRepo = new EventRepository(db);
  const generatorAdapter = new GeneratorAdapter();

  // Set malformed/truncated fixture
  generatorAdapter.setFixture('c_art_bad', {
    title: 'Short title',
    body: 'Too short.', // Less than 50 chars
  });

  const workspace = new ArticleWorkspace({
    articleRepo,
    candidateRepo,
    eventRepo,
    generatorAdapter,
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_art_bad',
    topic: 'Broken Output Topic',
    dedupe_key: 'broken-output-topic',
  });

  await assert.rejects(async () => {
    await workspace.createInitialDraft(cand.candidate_id, []);
  }, GenerationError);
});

test('ArticleWorkspace & INV-008: Material revision creates new version and sets status to READY_FOR_GATE', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const eventRepo = new EventRepository(db);
  const generatorAdapter = new GeneratorAdapter();
  const workspace = new ArticleWorkspace({
    articleRepo,
    candidateRepo,
    eventRepo,
    generatorAdapter,
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_art_rev',
    topic: 'Smart Thermostat Guide',
    dedupe_key: 'smart-thermostat-guide',
  });

  const { article, version: v1 } = await workspace.createInitialDraft(cand.candidate_id, []);

  // Simulate article being previously approved
  articleRepo.updateEditorialStatus(article.article_id, EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION);

  // Now create revised version with material changes
  const { article: updatedArt, version: v2 } = workspace.createRevisedVersion(article.article_id, {
    title: 'Updated Smart Thermostat Guide 2026',
    body: 'Completely revised and expanded guide body exceeding minimum length requirement.',
    changeSummary: 'Addressed quality gate finding on reader value',
    materialChange: true,
  });

  assert.strictEqual(v2.version_number, 2);
  assert.notStrictEqual(v2.content_fingerprint, v1.content_fingerprint);
  // Status MUST revert to READY_FOR_GATE, invalidating old approval!
  assert.strictEqual(updatedArt.editorial_status, EDITORIAL_STATUS.READY_FOR_GATE);
});
