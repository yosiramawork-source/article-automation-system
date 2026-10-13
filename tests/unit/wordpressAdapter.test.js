import test from 'node:test';
import assert from 'node:assert';
import { WordPressAdapter } from '../../src/modules/adapters/wordpressAdapter.js';
import { TimeoutError, PublicationError } from '../../src/core/errors.js';

test('WordPressAdapter: Creates post and queries by operationKey in mock mode', async () => {
  const adapter = new WordPressAdapter({ mockMode: true });

  const res = await adapter.createPost({
    operationKey: 'op_test_1',
    title: 'Test Article Title',
    content: 'Full article body',
    slug: 'test-article-title',
  });

  assert.ok(res.id);
  assert.strictEqual(res.title, 'Test Article Title');

  // Query back
  const queried = await adapter.queryPostByOperationKey('op_test_1');
  assert.ok(queried);
  assert.strictEqual(queried.id, res.id);
});

test('WordPressAdapter: Simulates timeout after send', async () => {
  const adapter = new WordPressAdapter({ mockMode: true });
  adapter.setSimulatedError('TIMEOUT');

  await assert.rejects(async () => {
    await adapter.createPost({
      operationKey: 'op_timeout_1',
      title: 'Timeout Post',
      content: 'Body',
      slug: 'timeout-post',
    });
  }, TimeoutError);

  // Even though client got timeout, the post exists remotely
  const remotelyCreated = await adapter.queryPostByOperationKey('op_timeout_1');
  assert.ok(remotelyCreated, 'Server side post must exist for timeout simulation');
});

test('WordPressAdapter: Simulates explicit rejection', async () => {
  const adapter = new WordPressAdapter({ mockMode: true });
  adapter.setSimulatedError('REJECTION');

  await assert.rejects(async () => {
    await adapter.createPost({
      operationKey: 'op_reject_1',
      title: 'Reject Post',
      content: 'Body',
      slug: 'reject-post',
    });
  }, PublicationError);
});
