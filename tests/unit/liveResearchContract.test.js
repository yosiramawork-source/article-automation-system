import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { ResearchSourceAdapter } from '../../src/modules/adapters/sourceAdapter.js';
import { loadConfig } from '../../src/config/index.js';
import { createPipeline } from '../../src/pipeline/factory.js';

test('ResearchSourceAdapter: Mock mode returns fixture with SUFFICIENT evidence', async () => {
  const adapter = new ResearchSourceAdapter({ mockMode: true });
  const result = await adapter.fetchResearch({
    candidate_id: 'cand_test_mock',
    topic: 'Heat Pump Efficiency Basics',
    dedupe_key: 'heat-pump-efficiency-basics',
  });

  assert.strictEqual(result.source.kind, 'FIXTURE');
  assert.strictEqual(result.verification_status, 'SUFFICIENT');
  assert.ok(result.source.url.includes('example.org'));
  assert.strictEqual(result.evidence_items.length, 2);
});

test('ResearchSourceAdapter: Live mode never returns fixture on empty or failing URL', async () => {
  const adapter = new ResearchSourceAdapter({ mockMode: false });
  const resultNoUrls = await adapter.fetchResearch({
    candidate_id: 'cand_test_no_urls',
    topic: 'Heat Pump Efficiency Basics',
  });

  assert.strictEqual(resultNoUrls.source.kind, 'LIVE_SOURCE');
  assert.notStrictEqual(resultNoUrls.source.kind, 'FIXTURE');
  assert.strictEqual(resultNoUrls.verification_status, 'UNAVAILABLE');
  assert.ok(resultNoUrls.gaps.length > 0);
  assert.ok(!resultNoUrls.source.url.includes('example.org'));
});

test('ResearchSourceAdapter: Multi-seed fallback skips failing URL and extracts from next valid source', async () => {
  let requestCount = 0;
  const sampleHtml = `<!DOCTYPE html>
<html>
<head><title>Heat Pump Efficiency Guide</title></head>
<body>
  <h1>Heat Pump Efficiency Optimization</h1>
  <p>Certified tests confirm heat pump performance yields up to 45 percent energy savings compared to baseboard heat.</p>
  <p>Standard installation procedure requires annual coil maintenance and airflow measurement to optimize seasonal COP.</p>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    requestCount++;
    if (req.url === '/not-found') {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('<h1>404 Not Found</h1>');
    } else if (req.url === '/valid-guide') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(sampleHtml);
    } else {
      res.writeHead(500);
      res.end();
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const url1 = `http://127.0.0.1:${port}/not-found`;
  const url2 = `http://127.0.0.1:${port}/valid-guide`;

  try {
    const adapter = new ResearchSourceAdapter({
      mockMode: false,
      allowLocalhost: true,
      seedUrls: [url1, url2],
    });

    const result = await adapter.fetchResearch({
      candidate_id: 'cand_fallback_test',
      topic: 'Heat Pump Efficiency Optimization',
    });

    assert.strictEqual(result.source.kind, 'LIVE_SOURCE');
    assert.strictEqual(result.source.url, url2);
    assert.strictEqual(result.verification_status, 'SUFFICIENT');
    assert.strictEqual(result.source.title, 'Heat Pump Efficiency Guide');
    assert.strictEqual(result.evidence_items.length, 2);
    assert.ok(result.evidence_items[0].support.includes('45 percent energy savings'));
    assert.ok(requestCount >= 2, 'Must have attempted url1 before falling back to url2');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter: All sources failing yields UNAVAILABLE and records all gaps without fixture fallback', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(503, { 'Content-Type': 'text/plain' });
    res.end('Service Unavailable');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/fail`;

  try {
    const adapter = new ResearchSourceAdapter({
      mockMode: false,
      allowLocalhost: true,
      seedUrls: [url],
    });

    const result = await adapter.fetchResearch({
      candidate_id: 'cand_all_fail',
      topic: 'Heat Pump Efficiency Basics',
    });

    assert.strictEqual(result.source.kind, 'LIVE_SOURCE');
    assert.notStrictEqual(result.source.kind, 'FIXTURE');
    assert.strictEqual(result.verification_status, 'UNAVAILABLE');
    assert.ok(result.gaps.some((g) => g.includes('503')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter: Dangerous SSRF redirect is blocked safely', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/redirect-loopback') {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    } else {
      res.writeHead(200);
      res.end('OK');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const redirectUrl = `http://127.0.0.1:${port}/redirect-loopback`;

  try {
    const adapter = new ResearchSourceAdapter({
      mockMode: false,
      allowLocalhost: true,
      seedUrls: [redirectUrl],
    });

    const result = await adapter.fetchResearch({
      candidate_id: 'cand_ssrf',
      topic: 'Heat Pump Efficiency Basics',
    });

    assert.strictEqual(result.source.kind, 'LIVE_SOURCE');
    assert.strictEqual(result.verification_status, 'UNAVAILABLE');
    assert.ok(result.gaps.some((g) => g.includes('prohibited private IP') || g.includes('Transport or security check failed')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Config & Factory: RESEARCH_* environment correctly configures live research', () => {
  const originalEnv = { ...process.env };
  try {
    process.env.RESEARCH_MOCK_MODE = 'false';
    process.env.RESEARCH_TIMEOUT_MS = '12000';
    process.env.RESEARCH_SEED_URLS = 'https://example.com/one,https://example.com/two';

    const config = loadConfig();
    assert.strictEqual(config.research.mockMode, false);
    assert.strictEqual(config.research.timeoutMs, 12000);
    assert.deepStrictEqual(config.research.seedUrls, ['https://example.com/one', 'https://example.com/two']);

    const pipeline = createPipeline({ config });
    assert.strictEqual(pipeline.adapters.sourceAdapter !== undefined, true);
    assert.strictEqual(pipeline.adapters.sourceAdapter.mockMode, false);
    assert.strictEqual(pipeline.adapters.sourceAdapter.timeoutMs, 12000);
    pipeline.db.close();
  } finally {
    process.env = originalEnv;
  }
});

test('ResearchSourceAdapter: Header, navigation, and footer text are rejected as non-substantive evidence', async () => {
  const chromeHtml = `<!DOCTYPE html>
<html>
<head><title>Heat Pump Efficiency Portal</title></head>
<body>
  <header>
    <p>Affordable Energy for Consumers Promoting access to reliable and cost-effective energy for households and businesses.</p>
  </header>
  <nav>
    <ul>
      <li><a href="/products">Facility and Fleet Optimization Energy-Efficient Products Product Search</a></li>
      <li><a href="/guidelines">Installation Specifications and Standards Overview</a></li>
    </ul>
  </nav>
  <main>
    <p>This portal serves as an informational index for consumers and commercial facility managers.</p>
  </main>
  <footer>
    <p>All rights reserved. Privacy Policy and Energy Efficiency Terms of Service 2026.</p>
  </footer>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(chromeHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/chrome-only`;

  try {
    const adapter = new ResearchSourceAdapter({
      mockMode: false,
      allowLocalhost: true,
      seedUrls: [url],
    });

    const result = await adapter.fetchResearch({
      candidate_id: 'cand_chrome_test',
      topic: 'Heat Pump Efficiency Basics',
    });

    assert.strictEqual(result.source.kind, 'LIVE_SOURCE');
    assert.strictEqual(result.verification_status, 'INSUFFICIENT');
    // Header/nav texts like "Affordable Energy" or "Product Search" must NOT be extracted as evidence
    assert.strictEqual(result.evidence_items.length, 0);
    assert.ok(result.gaps.some((g) => g.includes('lacks factual evidence')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter: Relevance and claim support are strictly decoupled', async () => {
  // Page discusses heat pumps extensively (RELEVANT) but offers zero quantitative savings or procedures (INSUFFICIENT)
  const relevantFluffHtml = `<!DOCTYPE html>
<html>
<head><title>All About Heat Pumps</title></head>
<body>
  <main>
    <h1>Heat Pumps in Modern Homes</h1>
    <p>Heat pumps are increasingly discussed in community forums as an alternative for domestic climate control.</p>
    <p>Many homeowners find heat pumps fascinating because they operate in both summer and winter seasons.</p>
  </main>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(relevantFluffHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/relevant-fluff`;

  try {
    const adapter = new ResearchSourceAdapter({
      mockMode: false,
      allowLocalhost: true,
      seedUrls: [url],
    });

    const result = await adapter.fetchResearch({
      candidate_id: 'cand_decoupled_test',
      topic: 'Heat Pump Efficiency Basics',
    });

    // Topic relevance must be RELEVANT because topic terms are present
    assert.strictEqual(result.relevance.status, 'RELEVANT');
    // But claim verification must be INSUFFICIENT because no factual benefit/procedural metrics exist
    assert.strictEqual(result.verification_status, 'INSUFFICIENT');
    assert.strictEqual(result.evidence_items.length, 0);
    assert.ok(result.gaps.some((g) => g.includes('claim_core_benefit') && g.includes('claim_practical_steps')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ResearchSourceAdapter: Substantive evidence correctly extracts claims with provenance', async () => {
  const substantiveHtml = `<!DOCTYPE html>
<html>
<head><title>Residential Heat Pumps Technical Guidance</title></head>
<body>
  <header>
    <p>Federal Energy Header Banner</p>
  </header>
  <main>
    <h1>Air Source Heat Pumps</h1>
    <p>FEMP calculates that ENERGY STAR qualified heat pumps yield lifetime energy cost savings exceeding 50 percent compared to baseboard electric heat.</p>
    <p>Technicians must ensure proper sizing and duct inspection according to quality installation guidelines to prevent efficiency losses.</p>
  </main>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(substantiveHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/substantive-guide`;

  try {
    const adapter = new ResearchSourceAdapter({
      mockMode: false,
      allowLocalhost: true,
      seedUrls: [url],
    });

    const result = await adapter.fetchResearch({
      candidate_id: 'cand_substantive_test',
      topic: 'Heat Pump Efficiency Basics',
    });

    assert.strictEqual(result.source.kind, 'LIVE_SOURCE');
    assert.strictEqual(result.source.url, url);
    assert.ok(result.source.accessed_at);
    assert.strictEqual(result.relevance.status, 'RELEVANT');
    assert.strictEqual(result.verification_status, 'SUFFICIENT');
    assert.strictEqual(result.risk_context.verification_confidence, 'HEURISTIC_AUTOMATED');
    assert.strictEqual(result.evidence_items.length, 2);

    const benefitItem = result.evidence_items.find((e) => e.claim_ref === 'claim_core_benefit');
    const procItem = result.evidence_items.find((e) => e.claim_ref === 'claim_practical_steps');

    assert.ok(benefitItem && benefitItem.support.includes('50 percent'));
    assert.ok(procItem && procItem.support.includes('proper sizing and duct inspection'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
