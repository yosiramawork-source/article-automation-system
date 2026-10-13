import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { WordPressAdapter } from '../../src/modules/adapters/wordpressAdapter.js';
import { GeneratorAdapter } from '../../src/modules/adapters/generatorAdapter.js';
import { DiscoveryAdapter } from '../../src/modules/adapters/discoveryAdapter.js';
import { ResearchSourceAdapter } from '../../src/modules/adapters/sourceAdapter.js';
import {
  AuthenticationError,
  PublicationError,
  RateLimitError,
  TimeoutError,
  GenerationError,
  ExternalServerError,
  ValidationError,
  SourceVerificationError,
} from '../../src/core/errors.js';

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
        assert.strictEqual(payload.stream, false, 'Payload must specify stream: false');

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

test('DiscoveryAdapter: Parses Atom feed, deduplicates, and rejects forbidden schemes', async () => {
  const sampleAtom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Clean Energy Standards</title>
  <entry>
    <title>Building Code Insulation Amendments 2026</title>
    <link href="https://example.org/insulation-code-2026" />
    <updated>2026-10-12T10:00:00Z</updated>
  </entry>
  <entry>
    <title>Building Code Insulation Amendments 2026</title>
    <link href="https://example.org/insulation-code-2026" />
    <updated>2026-10-12T10:00:00Z</updated>
  </entry>
</feed>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/atom+xml' });
    res.end(sampleAtom);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const feedUrl = `http://127.0.0.1:${port}/atom.xml`;

  try {
    const adapter = new DiscoveryAdapter({ mockMode: false });
    const items = await adapter.discoverFromFeed(feedUrl, { category: 'Standards' });
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].topic, 'Building Code Insulation Amendments 2026');
    assert.strictEqual(items[0].discovery.origin, 'FEED_DISCOVERY');

    await assert.rejects(async () => {
      await adapter.discoverFromFeed('file:///etc/passwd');
    }, /Forbidden protocol/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter Live: Detects off-topic content as INSUFFICIENT evidence', async () => {
  const offTopicHtml = `<!DOCTYPE html>
<html>
<head><title>Chocolate Chip Cookie Recipe</title></head>
<body>
  <h1>Grandma's Classic Chocolate Cookies</h1>
  <p>To make the best chocolate cookies, combine two cups of flour, melted butter, sugar, and semi-sweet chocolate chips in a large mixing bowl.</p>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(offTopicHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const pageUrl = `http://127.0.0.1:${port}/cookies.html`;

  try {
    const adapter = new ResearchSourceAdapter({ mockMode: false });
    const research = await adapter.fetchResearch({
      candidate_id: 'c_solar_inverter',
      topic: 'Solar Power Inverter Efficiency Guidelines',
      discovery: { source_url: pageUrl },
    });

    assert.strictEqual(research.verification_status, 'INSUFFICIENT');
    assert.ok(research.gaps[0].includes('off-topic'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WordPressAdapter Live Contract: Maps 429 to RateLimitError, 500 to ExternalServerError, and 504 to TimeoutError', async () => {
  const rateLimitAuth = `Basic ${Buffer.from('rate_limit_user:wp_pass_dummy').toString('base64')}`;
  const serverErrAuth = `Basic ${Buffer.from('server_err_user:wp_pass_dummy').toString('base64')}`;
  const timeoutAuth = `Basic ${Buffer.from('timeout_user:wp_pass_dummy').toString('base64')}`;

  const server = http.createServer((req, res) => {
    if (req.headers['authorization'] === rateLimitAuth) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '30' });
      res.end(JSON.stringify({ code: 'rate_limited', message: 'Too Many Requests' }));
    } else if (req.headers['authorization'] === serverErrAuth) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Gateway Crash');
    } else if (req.headers['authorization'] === timeoutAuth) {
      res.writeHead(504, { 'Content-Type': 'text/plain' });
      res.end('Gateway Timeout');
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const adapter429 = new WordPressAdapter({
      mockMode: false,
      apiUrl: baseUrl,
      username: 'rate_limit_user',
      applicationPassword: 'wp_pass_dummy',
      timeoutMs: 2000,
    });
    await assert.rejects(async () => {
      await adapter429.createPost({ operationKey: 'op_rate', title: 'T', content: 'C', slug: 's' });
    }, (err) => err instanceof RateLimitError && err.details?.retryAfterSeconds === 30);

    const adapter500 = new WordPressAdapter({
      mockMode: false,
      apiUrl: baseUrl,
      username: 'server_err_user',
      applicationPassword: 'wp_pass_dummy',
      timeoutMs: 2000,
    });
    await assert.rejects(async () => {
      await adapter500.createPost({ operationKey: 'op_500', title: 'T', content: 'C', slug: 's' });
    }, ExternalServerError);

    const adapter504 = new WordPressAdapter({
      mockMode: false,
      apiUrl: baseUrl,
      username: 'timeout_user',
      applicationPassword: 'wp_pass_dummy',
      timeoutMs: 2000,
    });
    await assert.rejects(async () => {
      await adapter504.createPost({ operationKey: 'op_504', title: 'T', content: 'C', slug: 's' });
    }, TimeoutError);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('SSRF & URL Safety: Rejects private IPs, bad protocols, bad redirects, and size caps', async () => {
  const { validateUrlSafety, safeHttpFetch } = await import('../../src/core/urlSafety.js');

  // 1. Forbidden schemes
  await assert.rejects(async () => {
    await validateUrlSafety('ftp://example.com/file');
  }, ValidationError);

  await assert.rejects(async () => {
    await validateUrlSafety('file:///etc/passwd');
  }, ValidationError);

  // 2. Private IP blocking
  await assert.rejects(async () => {
    await validateUrlSafety('http://127.0.0.1:8080', { allowLocalhost: false });
  }, SourceVerificationError);

  await assert.rejects(async () => {
    await validateUrlSafety('http://169.254.169.254/latest/meta-data', { allowLocalhost: false });
  }, SourceVerificationError);

  await assert.rejects(async () => {
    await validateUrlSafety('http://10.0.1.5', { allowLocalhost: false });
  }, SourceVerificationError);

  await assert.rejects(async () => {
    await validateUrlSafety('http://192.168.1.1', { allowLocalhost: false });
  }, SourceVerificationError);

  // 3. DNS failure for non-existent domain
  await assert.rejects(async () => {
    await validateUrlSafety('http://nonexistent-domain-999888777.xyz', { allowLocalhost: false });
  }, SourceVerificationError);

  // 4. Test server with evil redirect to private loopback
  const server = http.createServer((req, res) => {
    if (req.url === '/redirect-to-private') {
      res.writeHead(302, { 'Location': 'http://169.254.169.254/secret' });
      res.end();
    } else if (req.url === '/oversized') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('X'.repeat(5000));
    } else if (req.url === '/bad-content-type') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end('binary data');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Malicious redirect to private IP must be blocked even when allowLocalhost=true (since 169.254.169.254 is never localhost)
    await assert.rejects(async () => {
      await safeHttpFetch(`${baseUrl}/redirect-to-private`, { allowLocalhost: true });
    }, SourceVerificationError);

    // Max bytes capping
    await assert.rejects(async () => {
      await safeHttpFetch(`${baseUrl}/oversized`, { allowLocalhost: true, maxBytes: 1000 });
    }, /Payload stream exceeded maximum allowed limit|exceeded maximum allowed limit/);

    // Content-Type restriction
    await assert.rejects(async () => {
      await safeHttpFetch(`${baseUrl}/bad-content-type`, {
        allowLocalhost: true,
        allowedContentTypes: ['text/html', 'application/xml'],
      });
    }, SourceVerificationError);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GeneratorAdapter Live Contract: Error taxonomy (500, 503, 504), malformed JSON, and usage absence', async () => {
  const server = http.createServer((req, res) => {
    const auth = req.headers['authorization'] || '';
    if (auth.includes('key_500')) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal AI compute crashed');
    } else if (auth.includes('key_503')) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Service Unavailable');
    } else if (auth.includes('key_504')) {
      res.writeHead(504, { 'Content-Type': 'text/plain' });
      res.end('Gateway Timeout from AI proxy');
    } else if (auth.includes('key_malformed')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ message: { content: 'Not a JSON object at all {broken' } }],
      }));
    } else if (auth.includes('key_no_usage')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              title: 'Article Without Usage',
              slug: 'no-usage-slug',
              body: '## Section\nArticle text without usage metrics in response body.',
            }),
          },
        }],
      }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const cand = { candidate_id: 'c_err', topic: 'Heat Pumps', dedupe_key: 'hp' };

    // 1. 500 Internal Server Error -> ExternalServerError
    const gen500 = new GeneratorAdapter({ mockMode: false, baseUrl, apiKey: 'key_500', timeoutMs: 2000 });
    await assert.rejects(async () => {
      await gen500.generateDraft(cand);
    }, ExternalServerError);

    // 2. 503 Service Unavailable -> ExternalServerError
    const gen503 = new GeneratorAdapter({ mockMode: false, baseUrl, apiKey: 'key_503', timeoutMs: 2000 });
    await assert.rejects(async () => {
      await gen503.generateDraft(cand);
    }, ExternalServerError);

    // 3. 504 Gateway Timeout -> TimeoutError
    const gen504 = new GeneratorAdapter({ mockMode: false, baseUrl, apiKey: 'key_504', timeoutMs: 2000 });
    await assert.rejects(async () => {
      await gen504.generateDraft(cand);
    }, TimeoutError);

    // 4. Malformed JSON output -> GenerationError
    const genMalformed = new GeneratorAdapter({ mockMode: false, baseUrl, apiKey: 'key_malformed', timeoutMs: 2000 });
    await assert.rejects(async () => {
      await genMalformed.generateDraft(cand);
    }, GenerationError);

    // 5. Response without usage -> records UNAVAILABLE cost
    const genNoUsage = new GeneratorAdapter({ mockMode: false, baseUrl, apiKey: 'key_no_usage', timeoutMs: 2000 });
    const draft = await genNoUsage.generateDraft(cand);
    assert.strictEqual(draft.usage.valueKind, 'UNAVAILABLE');
    assert.strictEqual(draft.usage.costStatus, 'UNAVAILABLE');
    assert.strictEqual(draft.usage.costAmount, null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter Live: General keywords without factual claim support yields INSUFFICIENT', async () => {
  // Page talks about heat pumps, but only with marketing fluff and generalities; no metrics, benefits, or procedural steps
  const fluffHtml = `<!DOCTYPE html>
<html>
<head><title>Heat Pumps Welcome Page</title></head>
<body>
  <h1>Heat Pumps Are Interesting Devices</h1>
  <p>Heat pumps are very interesting machines that many people talk about when discussing modern equipment.</p>
  <p>You can find heat pumps in various stores and catalogs across the country during different seasons.</p>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(fluffHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const pageUrl = `http://127.0.0.1:${port}/fluff.html`;

  try {
    const adapter = new ResearchSourceAdapter({ mockMode: false, allowLocalhost: true });
    const research = await adapter.fetchResearch({
      candidate_id: 'c_fluff',
      topic: 'Heat Pumps Efficiency',
      discovery: { source_url: pageUrl },
    });

    // Despite containing the words 'heat' and 'pumps', factual claim support is missing -> INSUFFICIENT
    assert.strictEqual(research.verification_status, 'INSUFFICIENT');
    assert.ok(research.gaps.length > 0);
    assert.ok(research.gaps[0].includes('lacks factual evidence supporting claims'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
