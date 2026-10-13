import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ResearchRepository } from '../../src/storage/repositories/researchRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { GateRepository } from '../../src/storage/repositories/gateRepo.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { PublicationRepository } from '../../src/storage/repositories/publicationRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { ValidationError, DomainError } from '../../src/core/errors.js';
import { CANDIDATE_STATUS, GATE_DECISION } from '../../src/core/constants.js';

test('ENTITY-001 & INV-001: Topic candidate creation and unique lookup', () => {
  const db = createDatabase({ inMemory: true });
  const repo = new CandidateRepository(db);

  const cand = repo.create({
    candidate_id: 'cand_1',
    topic: 'How to Choose a Home Air Monitor',
    dedupe_key: 'how-to-choose-a-home-air-monitor',
    category: 'Home',
    discovery: { origin: 'test_origin', context: 'sample' },
  });

  assert.strictEqual(cand.candidate_id, 'cand_1');
  assert.strictEqual(cand.candidate_status, CANDIDATE_STATUS.DISCOVERED);

  // Status transition
  const updated = repo.updateStatus('cand_1', CANDIDATE_STATUS.SELECTED, 'highest rank');
  assert.strictEqual(updated.candidate_status, CANDIDATE_STATUS.SELECTED);
  assert.strictEqual(updated.decision_reason, 'highest rank');
});

test('ENTITY-002 & INV-007: Referential integrity prevents orphan research record', () => {
  const db = createDatabase({ inMemory: true });
  const researchRepo = new ResearchRepository(db);

  assert.throws(() => {
    researchRepo.create({
      research_id: 'res_1',
      candidate_id: 'non_existent_cand',
      source: { url: 'https://example.com' },
      evidence_items: [{ claim_ref: 'c1', support: 'data' }],
      verification_status: 'SUFFICIENT',
    });
  }, /FOREIGN KEY constraint failed/);
});

test('ENTITY-003 & ENTITY-004: Article and monotonic Article Versions', () => {
  const db = createDatabase({ inMemory: true });
  const candRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);

  candRepo.create({
    candidate_id: 'cand_1',
    topic: 'Sample Topic',
    dedupe_key: 'sample-topic',
  });

  const article = articleRepo.createArticle({
    article_id: 'art_1',
    candidate_id: 'cand_1',
  });
  assert.strictEqual(article.article_id, 'art_1');

  // Version 1
  const v1 = articleRepo.createVersion({
    article_version_id: 'av_1_v1',
    article_id: 'art_1',
    title: 'Sample Title',
    body: 'Sample body text for version 1.',
  });
  assert.strictEqual(v1.version_number, 1);
  assert.ok(v1.content_fingerprint);

  // Version 2
  const v2 = articleRepo.createVersion({
    article_version_id: 'av_1_v2',
    article_id: 'art_1',
    title: 'Sample Title Updated',
    body: 'Sample body text for version 2.',
  });
  assert.strictEqual(v2.version_number, 2);

  const versions = articleRepo.findVersionsByArticleId('art_1');
  assert.strictEqual(versions.length, 2);
});

test('ENTITY-005 & INV-009: Mandatory check failure forbids PASS decision', () => {
  const db = createDatabase({ inMemory: true });
  const candRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const gateRepo = new GateRepository(db);

  candRepo.create({ candidate_id: 'c1', topic: 'T', dedupe_key: 't' });
  articleRepo.createArticle({ article_id: 'a1', candidate_id: 'c1' });
  articleRepo.createVersion({
    article_version_id: 'v1',
    article_id: 'a1',
    title: 'Title',
    body: 'Body',
  });

  // Mandatory check fails, but attempt to pass
  assert.throws(() => {
    gateRepo.create({
      gate_result_id: 'g1',
      article_version_id: 'v1',
      checks: [
        { name: 'source_traceability', outcome: 'FAIL', mandatory: true },
      ],
      decision: GATE_DECISION.PASS,
      aggregate_score: 95.0, // High score cannot override mandatory fail
    });
  }, ValidationError);
});

test('ENTITY-006 & INV-010: Job attempt count capped at 4, attempt 5 impossible', () => {
  const db = createDatabase({ inMemory: true });
  const jobRepo = new JobRepository(db);

  // Job creation with attempt_count 5 is rejected by invariant
  assert.throws(() => {
    jobRepo.create({
      job_id: 'job_overflow',
      job_type: 'GENERATION',
      stage: 'generation',
      dedupe_key: 'job:overflow',
      attempt_count: 5,
    });
  }, ValidationError);

  // Normal job starts at attempt 1
  const job = jobRepo.create({
    job_id: 'job_1',
    job_type: 'GENERATION',
    stage: 'generation',
    dedupe_key: 'job:1',
    attempt_count: 1,
  });
  assert.strictEqual(job.attempt_count, 1);
  assert.strictEqual(job.retry_count, 0);

  // Retry 1 (attempt 2)
  const j2 = jobRepo.recordAttemptAndFail('job_1', { message: 'err1' }, { retryable: true });
  assert.strictEqual(j2.attempt_count, 2);
  assert.strictEqual(j2.retry_count, 1);
  assert.strictEqual(j2.job_status, 'PENDING');

  // Retry 2 (attempt 3)
  const j3 = jobRepo.recordAttemptAndFail('job_1', { message: 'err2' }, { retryable: true });
  assert.strictEqual(j3.attempt_count, 3);
  assert.strictEqual(j3.retry_count, 2);

  // Retry 3 (attempt 4 - the third retry, final allowed)
  const j4 = jobRepo.recordAttemptAndFail('job_1', { message: 'err3' }, { retryable: true });
  assert.strictEqual(j4.attempt_count, 4);
  assert.strictEqual(j4.retry_count, 3);

  // Failing at attempt 4 MUST transition to HOLD, never attempt 5!
  const j5 = jobRepo.recordAttemptAndFail('job_1', { message: 'err4' }, { retryable: true });
  assert.strictEqual(j5.job_status, 'HOLD');
  assert.strictEqual(j5.attempt_count, 4); // Still 4, not 5
});

test('ENTITY-007 & INV-004: Publication Record enforces unique operation_key', () => {
  const db = createDatabase({ inMemory: true });
  const candRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const jobRepo = new JobRepository(db);
  const pubRepo = new PublicationRepository(db);

  candRepo.create({ candidate_id: 'c1', topic: 'T', dedupe_key: 't' });
  articleRepo.createArticle({ article_id: 'a1', candidate_id: 'c1' });
  articleRepo.createVersion({ article_version_id: 'v1', article_id: 'a1', title: 'T', body: 'B' });
  jobRepo.create({ job_id: 'j1', job_type: 'PUBLICATION', stage: 'pub', dedupe_key: 'j:pub' });

  pubRepo.create({
    publication_id: 'pub_1',
    article_version_id: 'v1',
    job_id: 'j1',
    operation_key: 'op_unique_1',
  });

  // Duplicate operation_key rejected
  assert.throws(() => {
    pubRepo.create({
      publication_id: 'pub_2',
      article_version_id: 'v1',
      job_id: 'j1',
      operation_key: 'op_unique_1',
    });
  }, DomainError);
});

test('ENTITY-008 & INV-014: Execution Event redacts sensitive tokens and passwords', () => {
  const db = createDatabase({ inMemory: true });
  const eventRepo = new EventRepository(db);

  const ev = eventRepo.logEvent({
    event_id: 'ev_1',
    severity: 'INFO',
    event_type: 'DISPATCH_ATTEMPT',
    stage: 'publication',
    outcome: 'SENT',
    related_refs: {
      authToken: 'Bearer secret_1234567890',
      apiKey: 'secret_key_abcdef',
    },
    safe_details: {
      password: 'mypassword123',
      normalField: 'ok_to_log',
    },
  });

  assert.strictEqual(ev.related_refs.authToken, '[REDACTED]');
  assert.strictEqual(ev.related_refs.apiKey, '[REDACTED]');
  assert.strictEqual(ev.safe_details.password, '[REDACTED]');
  assert.strictEqual(ev.safe_details.normalField, 'ok_to_log');
});
