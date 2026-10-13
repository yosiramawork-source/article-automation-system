import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { ATTEMPT_RULES } from '../../src/core/constants.js';

const testDbPath = 'data/test_persistence.db';
const testBackupPath = 'data/test_backup.db';

test.before(() => {
  if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  if (fs.existsSync(testBackupPath)) fs.unlinkSync(testBackupPath);
});

test.after(() => {
  if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  if (fs.existsSync(testBackupPath)) fs.unlinkSync(testBackupPath);
});

test('INV-011: Persistence across restart preserves job state, checkpoints, and attempt counter', () => {
  // Step 1: Open database and create records
  let db = createDatabase({ dbPath: testDbPath });
  let candRepo = new CandidateRepository(db);
  let articleRepo = new ArticleRepository(db);
  let jobRepo = new JobRepository(db);

  candRepo.create({
    candidate_id: 'c_persist_1',
    topic: 'Durable Topic',
    dedupe_key: 'durable-topic',
  });

  articleRepo.createArticle({
    article_id: 'a_persist_1',
    candidate_id: 'c_persist_1',
  });

  const v1 = articleRepo.createVersion({
    article_version_id: 'v_persist_1',
    article_id: 'a_persist_1',
    title: 'Durable Title',
    body: 'Durable body text',
  });

  const job = jobRepo.create({
    job_id: 'j_persist_1',
    job_type: 'QUALITY_GATE',
    stage: 'gate_check',
    dedupe_key: 'gate:v_persist_1',
    subject_refs: { article_version_id: 'v_persist_1' },
    checkpoint_refs: { version_created: true, version_id: 'v_persist_1' },
    attempt_count: 1,
  });

  // Record an initial failure -> attempt 2 (retry 1)
  jobRepo.recordAttemptAndFail('j_persist_1', { message: 'first failure' }, { retryable: true });

  // Step 2: Close DB simulating restart/crash
  db.close();

  // Step 3: Reopen database from disk
  db = createDatabase({ dbPath: testDbPath });
  jobRepo = new JobRepository(db);
  articleRepo = new ArticleRepository(db);

  const restoredJob = jobRepo.findById('j_persist_1');
  assert.ok(restoredJob, 'Job must survive restart');
  assert.strictEqual(restoredJob.attempt_count, 2, 'Attempt count must not reset after restart');
  assert.strictEqual(restoredJob.retry_count, 1);
  assert.strictEqual(restoredJob.checkpoint_refs.version_id, 'v_persist_1', 'Checkpoint must be retained');
  assert.strictEqual(restoredJob.last_error.message, 'first failure');

  const restoredVersion = articleRepo.findVersionById('v_persist_1');
  assert.ok(restoredVersion, 'Version must survive restart');
  assert.strictEqual(restoredVersion.title, 'Durable Title');

  // Test backup
  db.backup(testBackupPath);
  assert.ok(fs.existsSync(testBackupPath), 'Backup file must exist');

  db.close();
});
