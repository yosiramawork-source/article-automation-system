import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { GateRepository } from '../../src/storage/repositories/gateRepo.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { PublicationRepository } from '../../src/storage/repositories/publicationRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { WordPressAdapter } from '../../src/modules/adapters/wordpressAdapter.js';
import { JobCoordinator } from '../../src/modules/jobCoordinator/index.js';
import { PublicationManager } from '../../src/modules/reconciliation/index.js';
import {
  REQUEST_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
  EDITORIAL_STATUS,
  GATE_DECISION,
} from '../../src/core/constants.js';
import { ValidationError, PublicationError } from '../../src/core/errors.js';

function setupEnvironment() {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const gateRepo = new GateRepository(db);
  const jobRepo = new JobRepository(db);
  const publicationRepo = new PublicationRepository(db);
  const eventRepo = new EventRepository(db);
  const wpAdapter = new WordPressAdapter({ mockMode: true });
  const jobCoordinator = new JobCoordinator({ jobRepo, eventRepo });

  const pubManager = new PublicationManager({
    publicationRepo,
    articleRepo,
    gateRepo,
    jobRepo,
    eventRepo,
    wpAdapter,
    jobCoordinator,
    defaultStatus: 'publish',
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_pub_test',
    topic: 'Heat Pump Guide',
    dedupe_key: 'heat-pump-guide',
  });

  const art = articleRepo.createArticle({
    article_id: 'a_pub_test',
    candidate_id: 'c_pub_test',
    editorial_status: EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION,
  });

  const ver = articleRepo.createVersion({
    article_version_id: 'v_pub_test',
    article_id: 'a_pub_test',
    title: 'Heat Pump Guide 2026',
    slug: 'heat-pump-guide-2026',
    body: '## Guide\nBody content.',
  });

  // Assign PASS gate result
  gateRepo.create({
    gate_result_id: 'g_pub_test',
    article_version_id: 'v_pub_test',
    checks: [{ name: 'source_traceability', outcome: 'PASS', mandatory: true }],
    decision: GATE_DECISION.PASS,
  });

  return { cand, art, ver, pubManager, wpAdapter, publicationRepo, gateRepo, articleRepo, jobRepo };
}

test('PublicationManager & INV-008: Rejects scheduling without current PASS gate result', () => {
  const { ver, pubManager, gateRepo, articleRepo } = setupEnvironment();

  // Create unapproved version
  const unapprovedVer = articleRepo.createVersion({
    article_version_id: 'v_unapproved',
    article_id: 'a_pub_test',
    title: 'Unapproved Version',
    body: 'Body',
  });

  assert.throws(() => {
    pubManager.schedulePublication('v_unapproved');
  }, ValidationError);
});

test('PublicationManager & INV-012: Transport success does not mark confirmed publication', async () => {
  const { ver, pubManager } = setupEnvironment();

  const { publicationRecord } = pubManager.schedulePublication(ver.article_version_id);
  const dispatched = await pubManager.dispatchPublication(publicationRecord.publication_id);

  assert.strictEqual(dispatched.request_status, REQUEST_STATUS.RESPONSE_RECORDED);
  assert.strictEqual(dispatched.wordpress_status, WORDPRESS_STATUS.UNKNOWN, 'HTTP 200 must NOT automatically confirm publication');
  assert.strictEqual(dispatched.reconciliation_status, RECONCILIATION_STATUS.PENDING);
  assert.strictEqual(dispatched.confirmed_at, null);
});

test('PublicationManager & INV-012: Independent reconciliation confirms publication with external post ID', async () => {
  const { ver, pubManager } = setupEnvironment();

  const { publicationRecord } = pubManager.schedulePublication(ver.article_version_id);
  await pubManager.dispatchPublication(publicationRecord.publication_id);

  // Run independent reconciliation
  const reconciled = await pubManager.reconcilePublication(publicationRecord.publication_id);

  assert.strictEqual(reconciled.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  assert.ok(reconciled.confirmed_at);
  assert.ok(reconciled.wordpress_post_id);
});

test('PublicationManager & RULE-036: Timeout after send sets UNKNOWN and forbids blind resend', async () => {
  const { ver, pubManager, wpAdapter } = setupEnvironment();

  const { publicationRecord } = pubManager.schedulePublication(ver.article_version_id);

  // Inject timeout
  wpAdapter.setSimulatedError('TIMEOUT');
  const timedOut = await pubManager.dispatchPublication(publicationRecord.publication_id);

  assert.strictEqual(timedOut.request_status, REQUEST_STATUS.UNKNOWN);
  assert.strictEqual(timedOut.reconciliation_status, RECONCILIATION_STATUS.PENDING);

  // Attempting blind resend is strictly rejected by RULE-036
  await assert.rejects(async () => {
    await pubManager.dispatchPublication(publicationRecord.publication_id);
  }, /Must reconcile before redispatching/);

  // Clear simulated error and reconcile
  wpAdapter.clearSimulatedError();
  const reconciled = await pubManager.reconcilePublication(publicationRecord.publication_id);

  assert.strictEqual(reconciled.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
});

test('PublicationManager & Prioritas 0: UNKNOWN + inconclusive query sets UNRESOLVED and blocks resend', async () => {
  const { ver, pubManager, wpAdapter, jobRepo } = setupEnvironment();

  const { publicationRecord } = pubManager.schedulePublication(ver.article_version_id);

  // Dispatch times out before post ID returned
  wpAdapter.setSimulatedError('TIMEOUT_BEFORE_SEND');
  const timedOut = await pubManager.dispatchPublication(publicationRecord.publication_id);
  assert.strictEqual(timedOut.request_status, REQUEST_STATUS.UNKNOWN);

  // Set simulated query to INCONCLUSIVE (e.g. index delay, partial search)
  wpAdapter.setSimulatedError('QUERY_INCONCLUSIVE');
  const reconciled = await pubManager.reconcilePublication(publicationRecord.publication_id);

  // Invariant: empty inconclusive query CANNOT assume NOT_FOUND for resend!
  assert.strictEqual(reconciled.request_status, REQUEST_STATUS.UNKNOWN);
  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.UNRESOLVED);

  // Job must be moved to HOLD
  const job = jobRepo.findById(reconciled.job_id);
  assert.strictEqual(job.job_status, 'HOLD');

  // Resend must still be BLOCKED
  await assert.rejects(async () => {
    await pubManager.dispatchPublication(publicationRecord.publication_id);
  }, /Must reconcile before redispatching/);
});

test('PublicationManager & Prioritas 0: UNKNOWN + certified conclusive absence sets NOT_STARTED and allows safe resend', async () => {
  const { ver, pubManager, wpAdapter } = setupEnvironment();

  const { publicationRecord } = pubManager.schedulePublication(ver.article_version_id);

  // Dispatch times out before response
  wpAdapter.setSimulatedError('TIMEOUT_BEFORE_SEND');
  await pubManager.dispatchPublication(publicationRecord.publication_id);

  // Adapter audit proves conclusively that post does not exist on remote server
  wpAdapter.clearSimulatedError();
  wpAdapter.setConclusiveAbsence(true);

  const reconciled = await pubManager.reconcilePublication(publicationRecord.publication_id);
  assert.strictEqual(reconciled.request_status, REQUEST_STATUS.NOT_STARTED);
  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  assert.strictEqual(reconciled.wordpress_status, WORDPRESS_STATUS.NOT_FOUND);

  // Resend is now safe and allowed
  const redispatched = await pubManager.dispatchPublication(publicationRecord.publication_id);
  assert.strictEqual(redispatched.request_status, REQUEST_STATUS.RESPONSE_RECORDED);
});

