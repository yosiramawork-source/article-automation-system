import test from 'node:test';
import assert from 'node:assert';
import { createDatabase } from '../../src/storage/database.js';
import { MeasurementRepository } from '../../src/storage/repositories/measurementRepo.js';
import { EventRepository } from '../../src/storage/repositories/eventRepo.js';
import { MeasurementImporter } from '../../src/modules/measurement/index.js';
import { MEASUREMENT_SCOPE } from '../../src/core/constants.js';

test('MeasurementImporter & INV-013: Preserves exact scope, period, and completeness without fabrication', () => {
  const db = createDatabase({ inMemory: true });
  const measurementRepo = new MeasurementRepository(db);
  const eventRepo = new EventRepository(db);
  const importer = new MeasurementImporter({ measurementRepo, eventRepo });

  const record = importer.importObservation({
    scope: MEASUREMENT_SCOPE.SITE,
    scopeRef: 'site_primary',
    period: { start_date: '2026-10-01', end_date: '2026-10-07' },
    sourceRef: 'google_search_console',
    metrics: { impressions: 1420, clicks: 48, ctr: 0.0338 },
    currency: 'USD',
    completeness: 'COMPLETE',
  });

  assert.strictEqual(record.scope, MEASUREMENT_SCOPE.SITE);
  assert.strictEqual(record.metrics.impressions, 1420);
  assert.strictEqual(record.completeness, 'COMPLETE');

  // Verify safe placeholder when external data is unavailable
  const unavail = importer.getUnavailableObservationPlaceholder({ scope: MEASUREMENT_SCOPE.ARTICLE });
  assert.strictEqual(unavail.status, 'UNAVAILABLE');
  assert.ok(unavail.reason);
});
