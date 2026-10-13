import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { WordPressAdapter } from '../../src/modules/adapters/wordpressAdapter.js';
import { GeneratorAdapter } from '../../src/modules/adapters/generatorAdapter.js';
import { DiscoveryAdapter } from '../../src/modules/adapters/discoveryAdapter.js';
import { ResearchSourceAdapter } from '../../src/modules/adapters/sourceAdapter.js';
import { AuthenticationError, PublicationError, RateLimitError, TimeoutError, GenerationError } from '../../src/core/errors.js';

test('WordPressAdapter Live Contract: Real HTTP dispatch and query over network socket', async () => {
  let receivedAuth = null;
  let receivedPayload = null;
  let requestCount = 0;

  const server = http.createServer((req, res) => {
    requestCount++;
    receivedAuth = req.headers['authorization'];

    if (req.method === 'POST' && req.url === '/wp-json/wp/v2/posts') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        receivedPayload = JSON.parse(body);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: 48921,
          title: { rendered: receivedPayload.title },
          slug: receivedPayload.slug,
          status: 'publish',
          link: 'https://testsite.example/p/48921',
          date: '2026-10-13T02:00:00Z',
        }));
      });
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/wp-json/wp/v2/posts?slug=')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          id: 48921,
          title: { rendered: 'Live Test Article' },
          slug: 'live-test-article',
          status: 'publish',
        },
      ]));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const adapter = new WordPressAdapter({
      mockMode: false,
      apiUrl: baseUrl,
      username: 'editor_bot',
      applicationPassword: 'abcd-efgh-ijkl-mnop',
      timeoutMs: 5000,
    });

    const result = await adapter.createPost({
      operationKey: 'op_live_test_1',
      title: 'Live Test Article',
      content: '## Section\nLive content body.',
      slug: 'live-test-article',
      status: 'publish',
    });

    assert.strictEqual(result.environment, 'LIVE');
    assert.strictEqual(result.id, '48921');
    assert.strictEqual(result.status, 'publish');
    assert.ok(receivedAuth.startsWith('Basic '));
    assert.strictEqual(receivedPayload.title, 'Live Test Article');

    // Query back
    const queried = await adapter.queryPostEvidence({ slug: 'live-test-article' });
    assert.ok(queried.post);
    assert.strictEqual(queried.post.id, '48921');
    assert.strictEqual(queried.conclusive, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GeneratorAdapter Live Contract: Real HTTP chat completions parsing and error classification', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/chat/completions') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const payload = JSON.parse(body);

        if (req.headers['authorization'] === 'Bearer test_key_valid') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            id: 'chatcmpl-test-123',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    title: 'Live Generated Heat Pump Guide',
                    slug: 'live-heat-pump-guide',
                    body: '## Introduction\nLive generated content with high factual depth.\n## Key Insights\nDetailed steps.\n## Conclusion\nSummary.',
                    language: 'en',
                    category: 'Home & Energy',
                  }),
                },
              },
            ],
            usage: {
              prompt_tokens: 350,
              completion_tokens: 180,
            },
          }));
        } else if (req.headers['authorization'] === 'Bearer test_key_401') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Invalid API Key' } }));
        } else if (req.headers['authorization'] === 'Bearer test_key_429') {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Quota exceeded' } }));
        }
      });
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Success case
    const adapterSuccess = new GeneratorAdapter({
      mockMode: false,
      baseUrl,
      apiKey: 'test_key_valid',
      model: 'test-model-v1',
    });

    const draft = await adapterSuccess.generateDraft({
      candidate_id: 'c_live_gen',
      topic: 'Live Heat Pump Guide',
      dedupe_key: 'live-heat-pump-guide',
      category: 'Home & Energy',
    });

    assert.strictEqual(draft.title, 'Live Generated Heat Pump Guide');
    assert.strictEqual(draft.usage.valueKind, 'ACTUAL');
    assert.strictEqual(draft.usage.promptTokens, 350);
    assert.strictEqual(draft.usage.completionTokens, 180);
    assert.ok(draft.usage.costAmount > 0);

    // 2. Auth error (401)
    const adapterAuth = new GeneratorAdapter({
      mockMode: false,
      baseUrl,
      apiKey: 'test_key_401',
    });
    await assert.rejects(async () => {
      await adapterAuth.generateDraft({ candidate_id: 'c2', topic: 'Topic' });
    }, AuthenticationError);

    // 3. Rate limit (429)
    const adapterRate = new GeneratorAdapter({
      mockMode: false,
      baseUrl,
      apiKey: 'test_key_429',
    });
    await assert.rejects(async () => {
      await adapterRate.generateDraft({ candidate_id: 'c3', topic: 'Topic' });
    }, RateLimitError);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('DiscoveryAdapter: Parses public RSS feed into candidate inputs with provenance', async () => {
  const sampleRss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
<channel>
  <title>US Energy Technology News</title>
  <link>https://www.energy.gov</link>
  <description>Official updates</description>
  <item>
    <title>New Incentives Announced for Heat Pump Water Heaters</title>
    <link>https://www.energy.gov/articles/new-heat-pump-water-heater-incentives-2026</link>
    <pubDate>Sun, 11 Oct 2026 14:00:00 GMT</pubDate>
  </item>
</channel>
</rss>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/rss+xml' });
    res.end(sampleRss);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const feedUrl = `http://127.0.0.1:${port}/rss.xml`;

  try {
    const adapter = new DiscoveryAdapter({ mockMode: false });
    const candidates = await adapter.discoverFromFeed(feedUrl, { category: 'Home & Energy' });

    assert.strictEqual(candidates.length, 1);
    const c = candidates[0];
    assert.strictEqual(c.topic, 'New Incentives Announced for Heat Pump Water Heaters');
    assert.strictEqual(c.discovery.origin, 'FEED_DISCOVERY');
    assert.strictEqual(c.discovery.source_url, 'https://www.energy.gov/articles/new-heat-pump-water-heater-incentives-2026');
    assert.strictEqual(c.opportunityInputs.search_intent, 'observed_from_news_lead');
    assert.strictEqual(c.opportunityInputs.competition, 'unavailable');
    assert.strictEqual(c.opportunityInputs.demand, 'unavailable');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter Live: Fetches public webpage and extracts verifiable evidence', async () => {
  const sampleHtml = `<!DOCTYPE html>
<html>
<head><title>Energy Efficient Heat Pumps Analysis 2026</title></head>
<body>
  <h1>Energy Efficient Heat Pumps</h1>
  <p>According to certified laboratory testing, modern heat pumps provide up to 50 percent energy savings compared to conventional electric resistance heaters.</p>
  <p>Proper installation requires professional sizing calculation, regular filter cleaning, and thermostat optimization to maximize seasonal COP efficiency.</p>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(sampleHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const pageUrl = `http://127.0.0.1:${port}/heat-pumps.html`;

  try {
    const adapter = new ResearchSourceAdapter({ mockMode: false });
    const research = await adapter.fetchResearch({
      candidate_id: 'c_heat_pumps',
      topic: 'Energy Efficient Heat Pumps',
      discovery: { source_url: pageUrl },
    });

    assert.strictEqual(research.verification_status, 'SUFFICIENT');
    assert.strictEqual(research.source.kind, 'LIVE_SOURCE');
    assert.strictEqual(research.source.title, 'Energy Efficient Heat Pumps Analysis 2026');
    assert.ok(research.evidence_items.length >= 2);
    assert.ok(research.evidence_items[0].support.includes('50 percent energy savings'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
