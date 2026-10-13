import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { createDatabase } from '../../src/storage/database.js';
import { CandidateRepository } from '../../src/storage/repositories/candidateRepo.js';
import { ArticleRepository } from '../../src/storage/repositories/articleRepo.js';
import { GateRepository } from '../../src/storage/repositories/gateRepo.js';
import { JobRepository } from '../../src/storage/repositories/jobRepo.js';
import { PublicationRepository } from '../../src/storage/repositories/publicationRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { WordPressAdapter } from '../../src/modules/adapters/wordpressAdapter.js';
import { GeneratorAdapter } from '../../src/modules/adapters/generatorAdapter.js';
import { JobCoordinator } from '../../src/modules/jobCoordinator/index.js';
import { PublicationManager } from '../../src/modules/publication/index.js';
import { PublicationDispatcher } from '../../src/modules/publication/publicationDispatcher.js';
import { createPipeline } from '../../src/pipeline/factory.js';
import { loadConfig } from '../../src/config/index.js';
import {
  GATE_DECISION,
  EDITORIAL_STATUS,
  WORDPRESS_STATUS,
  RECONCILIATION_STATUS,
  REQUEST_STATUS,
} from '../../src/core/constants.js';
import { PublicationError } from '../../src/core/errors.js';

test('Safety: PublicationDispatcher without status defaults to draft', async () => {
  const db = createDatabase({ inMemory: true });
  const candidateRepo = new CandidateRepository(db);
  const articleRepo = new ArticleRepository(db);
  const gateRepo = new GateRepository(db);
  const publicationRepo = new PublicationRepository(db);
  const eventRepo = new EventRepository(db);
  const wpAdapter = new WordPressAdapter({ mockMode: true });

  const dispatcher = new PublicationDispatcher({
    publicationRepo,
    articleRepo,
    gateRepo,
    wpAdapter,
    eventRepo,
    defaultStatus: 'draft',
  });

  const cand = candidateRepo.create({
    candidate_id: 'c_safe_1',
    topic: 'Draft Default Topic',
    dedupe_key: 'draft-default-topic',
  });
  const art = articleRepo.createArticle({
    article_id: 'a_safe_1',
    candidate_id: cand.candidate_id,
    editorial_status: EDITORIAL_STATUS.APPROVED_FOR_PUBLICATION,
  });
  const ver = articleRepo.createVersion({
    article_version_id: 'v_safe_1',
    article_id: art.article_id,
    title: 'Draft Default Title',
    slug: 'draft-default-title',
    body: '## Intro\nValid content for draft.\n## Conclusion\nSafe.',
  });
  gateRepo.create({
    gate_result_id: 'g_safe_1',
    article_version_id: ver.article_version_id,
    decision: GATE_DECISION.PASS,
    attempt_count: 1,
    mandatory_passed: true,
    checks: [{ check_name: 'safety_check', mandatory: true, outcome: 'PASS', score: 1.0 }],
  });

  const jobRepo = new JobRepository(db);
  jobRepo.create({
    job_id: 'job_safe_dummy_1',
    job_type: 'PUBLICATION',
    stage: 'publication',
    candidate_id: cand.candidate_id,
    dedupe_key: 'dedupe_safe_dummy',
  });

  const pub = publicationRepo.create({
    publication_id: 'pub_safe_1',
    article_version_id: ver.article_version_id,
    job_id: 'job_safe_dummy_1',
    target_site_ref: 'wp_test',
    operation_key: 'op_safe_draft_default',
  });

  // Call dispatch without options.status
  await dispatcher.dispatchPublication(pub.publication_id);

  const remotePost = wpAdapter.mockRemotePosts.get(pub.operation_key);
  assert.ok(remotePost, 'Remote post should be created');
  assert.strictEqual(remotePost.status, 'draft', 'Status in WordPress must default to draft');

  db.close();
});

test('Safety: Pipeline and process-queue produce DRAFT and never publish publicly by default', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // 1. Single pipeline run without status overrides
  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Safe Default Pipeline Topic',
    category: 'Renewable',
    discovery: { origin: 'reader_forum' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 25 },
  });

  assert.strictEqual(result.status, 'COMPLETE');
  assert.strictEqual(result.publicationRecord.wordpress_status, WORDPRESS_STATUS.DRAFT);
  assert.strictEqual(result.publicationRecord.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);

  const remotePost1 = pipeline.adapters.wpAdapter.mockRemotePosts.get(result.publicationRecord.operation_key);
  assert.strictEqual(remotePost1.status, 'draft', 'Post on WordPress must be draft, never publish');

  // 2. Batch process queue without status overrides
  pipeline.repositories.candidateRepo.create({
    candidate_id: 'cand_queue_safe_1',
    topic: 'Safe Queue Item One',
    dedupe_key: 'safe-queue-one',
    category: 'Energy',
    status: 'DISCOVERED',
  });

  const summary = await pipeline.queueProcessor.processQueue(1);
  assert.strictEqual(summary.succeeded, 1);

  const pubs = pipeline.repositories.publicationRepo.findAll();
  const queuePub = pubs.find(p => p.publication_id !== result.publicationRecord.publication_id);
  assert.ok(queuePub, 'Queue item publication record must exist');
  assert.strictEqual(queuePub.wordpress_status, WORDPRESS_STATUS.DRAFT);
  assert.strictEqual(queuePub.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);

  pipeline.db.close();
});

test('Safety: Publish status only occurs when chosen explicitly via options', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  const result = await pipeline.runner.runPipelineForCandidate({
    topic: 'Explicit Publish Topic',
    category: 'Energy',
    discovery: { origin: 'reader_forum' },
    opportunityInputs: { search_intent: 'high', competition: 'low', demand: 25 },
  }, {
    publicationOptions: { status: 'publish' },
  });

  assert.strictEqual(result.status, 'COMPLETE');
  assert.strictEqual(result.publicationRecord.wordpress_status, WORDPRESS_STATUS.PUBLISHED);
  assert.strictEqual(result.publicationRecord.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);

  const remotePost = pipeline.adapters.wpAdapter.mockRemotePosts.get(result.publicationRecord.operation_key);
  assert.strictEqual(remotePost.status, 'publish', 'Status must be publish when explicitly requested');

  pipeline.db.close();
});

test('Safety: Future status requires valid date in future and throws error on invalid/missing date', async () => {
  const wpClient = new WordPressAdapter({ mockMode: true });

  // 1. Missing date on client level
  await assert.rejects(
    async () => {
      await wpClient.createPost({
        operationKey: 'op_future_missing_date',
        title: 'Title',
        content: 'Content',
        slug: 'slug-future',
        status: 'future',
      });
    },
    (err) => err instanceof PublicationError && err.message.includes('requires a valid future date')
  );

  // 2. Past date on client level
  await assert.rejects(
    async () => {
      await wpClient.createPost({
        operationKey: 'op_future_past_date',
        title: 'Title',
        content: 'Content',
        slug: 'slug-future-past',
        status: 'future',
        date: '2020-01-01T00:00:00Z',
      });
    },
    (err) => err instanceof PublicationError && err.message.includes('future')
  );

  // 3. Valid future date succeeds with SCHEDULED
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });
  const validFutureDate = new Date(Date.now() + 86400000 * 5).toISOString();
  const successFuture = await pipeline.runner.runPipelineForCandidate({
    topic: 'Future Valid Date Topic',
    category: 'Tech',
    discovery: { origin: 'test' },
  }, {
    publicationOptions: { status: 'future', date: validFutureDate },
  });

  assert.strictEqual(successFuture.status, 'COMPLETE');
  assert.strictEqual(successFuture.publicationRecord.wordpress_status, WORDPRESS_STATUS.SCHEDULED);

  pipeline.db.close();
});

test('Safety: UNKNOWN state does not trigger blind resend without conclusive reconciliation', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });

  // Simulate timeout on first dispatch
  pipeline.adapters.wpAdapter.setSimulatedError('TIMEOUT');

  const result = await pipeline.runner.runPipelineForCandidate(
    { topic: 'Blind Resend Safety Topic', discovery: { origin: 'test' } },
    { interruptAtCheckpoint: 'after_schedule' }
  );

  const pubId = result.publicationRecord.publication_id;
  await pipeline.modules.publicationManager.dispatchPublication(pubId);

  const recordAfterTimeout = pipeline.repositories.publicationRepo.findById(pubId);
  assert.strictEqual(recordAfterTimeout.request_status, REQUEST_STATUS.UNKNOWN);
  assert.strictEqual(recordAfterTimeout.reconciliation_status, RECONCILIATION_STATUS.PENDING);

  // Attempt to call dispatch again while UNKNOWN without reconciliation must be rejected (RULE-036)
  await assert.rejects(
    async () => {
      await pipeline.modules.publicationManager.dispatchPublication(pubId);
    },
    (err) => err instanceof PublicationError && (err.message.includes('Must reconcile') || err.message.includes('reconciliation PENDING'))
  );

  pipeline.db.close();
});

test('Safety: AI Provider default base URL is https://api.openai.com/v1 and strips trailing slash', () => {
  const configDefault = loadConfig();
  assert.strictEqual(configDefault.aiProvider.baseUrl, 'https://api.openai.com/v1');

  const adapterDefault = new GeneratorAdapter();
  assert.strictEqual(adapterDefault.baseUrl, 'https://api.openai.com/v1');

  // Custom with trailing slash
  const configTrailing = loadConfig({ aiProvider: { baseUrl: 'https://custom-ai.internal/v1///' } });
  assert.strictEqual(configTrailing.aiProvider.baseUrl, 'https://custom-ai.internal/v1');

  const adapterTrailing = new GeneratorAdapter({ baseUrl: 'https://custom-ai.internal/v1///' });
  assert.strictEqual(adapterTrailing.baseUrl, 'https://custom-ai.internal/v1');
});

test('Safety: Factory forwards custom AI_BASE_URL to generatorAdapter', () => {
  const pipeline = createPipeline({
    configOverrides: {
      storage: { inMemory: true },
      aiProvider: {
        baseUrl: 'https://my-custom-proxy.internal/v1',
      },
    },
  });

  assert.strictEqual(pipeline.adapters.generatorAdapter.baseUrl, 'https://my-custom-proxy.internal/v1');
  pipeline.db.close();
});

test('Safety: GeneratorAdapter routes chat completions request to custom base URL over local HTTP socket', async () => {
  let receivedEndpoint = '';
  let receivedAuth = '';
  let receivedBody = null;

  const server = http.createServer((req, res) => {
    receivedEndpoint = req.url;
    receivedAuth = req.headers['authorization'];

    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      receivedBody = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: 'Clean Custom Base URL Guide',
                slug: 'clean-custom-base-url-guide',
                body: '## Introduction\nTesting custom endpoint routing.\n## Practical Steps\n1. Step A\n## Conclusion\nWorks.',
                language: 'en',
                category: 'Architecture',
              }),
            },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 85 },
      }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const customBaseUrl = `http://127.0.0.1:${port}/custom-prefix/v1`;

  try {
    const adapter = new GeneratorAdapter({
      mockMode: false,
      baseUrl: customBaseUrl,
      apiKey: 'test-secret-key-12345',
      model: 'custom-model-x',
    });

    const res = await adapter.generateDraft({
      candidate_id: 'cand_test_socket',
      topic: 'Clean Custom Base URL Guide',
      category: 'Architecture',
      dedupe_key: 'custom-base-url',
    });

    assert.strictEqual(receivedEndpoint, '/custom-prefix/v1/chat/completions');
    assert.strictEqual(receivedAuth, 'Bearer test-secret-key-12345');
    assert.strictEqual(receivedBody.stream, false, 'Chat completions payload must enforce non-streaming response (stream: false)');
    assert.strictEqual(res.title, 'Clean Custom Base URL Guide');
    assert.strictEqual(res.usage.promptTokens, 120);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Safety: API key is never exposed in error messages or logs on generator failure', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Internal LLM crash' } }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const adapter = new GeneratorAdapter({
      mockMode: false,
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'sk-super-secret-do-not-leak-999',
    });

    await assert.rejects(
      async () => {
        await adapter.generateDraft({ candidate_id: 'cand_fail', topic: 'Fail Topic' });
      },
      (err) => {
        const errStr = String(err) + ' ' + JSON.stringify(err);
        assert.ok(!errStr.includes('sk-super-secret-do-not-leak-999'), 'API key must never appear in error');
        return true;
      }
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
