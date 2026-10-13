import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { WordPressRestClient } from '../../src/modules/adapters/wordpress/wordpressRestClient.js';
import { MockWordPressClient } from '../../src/modules/adapters/wordpress/mockWordPressClient.js';
import { createPipeline } from '../../src/pipeline/factory.js';
import { PublicationError, TimeoutError } from '../../src/core/errors.js';
import { WORDPRESS_STATUS, RECONCILIATION_STATUS, REQUEST_STATUS } from '../../src/core/constants.js';

test('WordPressRestClient: Draft without date sends status draft and omits date', async () => {
  let receivedPayload = null;

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      receivedPayload = JSON.parse(body);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 101,
        title: { rendered: receivedPayload.title },
        slug: receivedPayload.slug,
        status: receivedPayload.status,
      }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const client = new WordPressRestClient({
      apiUrl: `http://127.0.0.1:${port}`,
      username: 'user_test',
      applicationPassword: 'wp_pass_dummy',
    });

    const result = await client.createPost({
      operationKey: 'op_draft_1',
      title: 'Draft Post Title',
      content: 'Draft content body',
      slug: 'draft-post-title',
      status: 'draft',
    });

    assert.strictEqual(result.id, '101');
    assert.strictEqual(result.status, 'draft');
    assert.strictEqual(receivedPayload.status, 'draft');
    assert.strictEqual(receivedPayload.date, undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WordPressRestClient: Publish status creates post with status publish', async () => {
  let receivedPayload = null;

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      receivedPayload = JSON.parse(body);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 102,
        title: { rendered: receivedPayload.title },
        slug: receivedPayload.slug,
        status: receivedPayload.status,
      }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const client = new WordPressRestClient({
      apiUrl: `http://127.0.0.1:${port}`,
      username: 'user_test',
      applicationPassword: 'wp_pass_dummy',
    });

    const result = await client.createPost({
      operationKey: 'op_pub_1',
      title: 'Published Post Title',
      content: 'Publish content body',
      slug: 'published-post-title',
      status: 'publish',
    });

    assert.strictEqual(result.id, '102');
    assert.strictEqual(result.status, 'publish');
    assert.strictEqual(receivedPayload.status, 'publish');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WordPressRestClient: Future status with valid future ISO date sends status future and date string', async () => {
  let receivedPayload = null;
  const futureIso = new Date(Date.now() + 86400000 * 2).toISOString(); // 2 days in the future

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      receivedPayload = JSON.parse(body);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 103,
        title: { rendered: receivedPayload.title },
        slug: receivedPayload.slug,
        status: receivedPayload.status,
        date: receivedPayload.date,
      }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const client = new WordPressRestClient({
      apiUrl: `http://127.0.0.1:${port}`,
      username: 'user_test',
      applicationPassword: 'wp_pass_dummy',
    });

    const result = await client.createPost({
      operationKey: 'op_future_1',
      title: 'Scheduled Post Title',
      content: 'Scheduled content body',
      slug: 'scheduled-post-title',
      status: 'future',
      date: futureIso,
    });

    assert.strictEqual(result.id, '103');
    assert.strictEqual(result.status, 'future');
    assert.strictEqual(receivedPayload.status, 'future');
    assert.strictEqual(receivedPayload.date, futureIso);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WordPressRestClient: Future status without date or with past/invalid date is rejected', async () => {
  const client = new WordPressRestClient({
    apiUrl: 'http://127.0.0.1:8080',
    username: 'user_test',
    applicationPassword: 'wp_pass_dummy',
  });

  // 1. Future without date
  await assert.rejects(async () => {
    await client.createPost({
      operationKey: 'op_no_date',
      title: 'T',
      content: 'C',
      slug: 's',
      status: 'future',
    });
  }, (err) => err instanceof PublicationError && err.message.includes('requires a valid future date'));

  // 2. Future with past date
  const pastIso = new Date(Date.now() - 3600000).toISOString();
  await assert.rejects(async () => {
    await client.createPost({
      operationKey: 'op_past_date',
      title: 'T',
      content: 'C',
      slug: 's',
      status: 'future',
      date: pastIso,
    });
  }, (err) => err instanceof PublicationError && err.message.includes('must be in the future'));

  // 3. Future with invalid date format
  await assert.rejects(async () => {
    await client.createPost({
      operationKey: 'op_bad_date',
      title: 'T',
      content: 'C',
      slug: 's',
      status: 'future',
      date: 'not_a_valid_date_format',
    });
  }, (err) => err instanceof PublicationError && err.message.includes('Invalid date format'));
});

test('MockWordPressClient & Reconciler: Reconciling future post confirms SCHEDULED status without duplicate', async () => {
  const pipeline = createPipeline({ configOverrides: { storage: { inMemory: true } } });
  const futureIso = new Date(Date.now() + 86400000 * 3).toISOString();

  // Create article and passing gate
  const cand = pipeline.repositories.candidateRepo.create({
    candidate_id: 'c_sched_1',
    topic: 'Solar Battery Storage Buying Guide',
    dedupe_key: 'solar-battery-storage-buying-guide',
  });
  const res = pipeline.repositories.researchRepo.create({
    research_id: 'r_sched_1',
    candidate_id: cand.candidate_id,
    source: { url: 'https://example.com' },
    evidence_items: [{ claim_ref: 'c1', support: 'verified' }],
    verification_status: 'SUFFICIENT',
  });
  const art = pipeline.repositories.articleRepo.createArticle({
    article_id: 'a_sched_1',
    candidate_id: cand.candidate_id,
  });
  const ver = pipeline.repositories.articleRepo.createVersion({
    article_version_id: 'v_sched_1',
    article_id: art.article_id,
    title: 'Solar Battery Storage Buying Guide: Full Cost Analysis',
    slug: 'solar-battery-storage-buying-guide',
    body: '## Introduction\nComprehensive technical guide on battery storage options.\n\n## Recommendations\nChoose lithium iron phosphate batteries for longevity and safety.\n\n## Conclusion\nSave money and stay powered.',
    research_refs: [res.research_id],
    language: 'en',
  });

  // Evaluate gate to PASS
  pipeline.modules.qualityManager.evaluateVersion(ver.article_version_id);

  // Schedule publication
  const { publicationRecord } = pipeline.modules.publicationManager.schedulePublication(ver.article_version_id);

  // Dispatch publication with future status and date
  await pipeline.modules.publicationManager.dispatchPublication(publicationRecord.publication_id, {
    status: 'future',
    date: futureIso,
  });

  // Reconcile
  const reconciled = await pipeline.modules.publicationManager.reconcilePublication(publicationRecord.publication_id);

  assert.strictEqual(reconciled.reconciliation_status, RECONCILIATION_STATUS.RESOLVED);
  assert.strictEqual(reconciled.wordpress_status, WORDPRESS_STATUS.SCHEDULED);
  assert.ok(reconciled.wordpress_post_id);

  // Asserting second reconciliation query does NOT duplicate post
  const secondRecon = await pipeline.modules.publicationManager.reconcilePublication(publicationRecord.publication_id);
  assert.strictEqual(secondRecon.wordpress_post_id, reconciled.wordpress_post_id);

  pipeline.db.close();
});
