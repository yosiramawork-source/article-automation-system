/**
 * Analytics & Revenue Measurement Repository
 * Handles ENTITY-010 Analytics Revenue Record (INV-013, FR-016)
 */

import { ValidationError } from '../../core/errors.js';
import { MEASUREMENT_SCOPE } from '../../core/constants.js';

export class MeasurementRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(record) {
    if (!record.measurement_id || !record.scope || !record.period || !record.source_ref || !record.completeness) {
      throw new ValidationError('Missing required fields for measurement record', { record });
    }

    if (!Object.values(MEASUREMENT_SCOPE).includes(record.scope)) {
      throw new ValidationError(`Invalid measurement scope: ${record.scope}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO analytics_revenue_records (
        measurement_id, scope, scope_ref, period,
        source_ref, retrieved_at, metrics, currency, completeness
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      record.measurement_id,
      record.scope,
      record.scope_ref || null,
      JSON.stringify(record.period),
      record.source_ref,
      record.retrieved_at || now,
      JSON.stringify(record.metrics || {}),
      record.currency || 'USD',
      record.completeness
    );

    return this.findById(record.measurement_id);
  }

  findById(id) {
    const row = this.db.prepare('SELECT * FROM analytics_revenue_records WHERE measurement_id = ?').get(id);
    if (!row) return null;
    return this._mapRow(row);
  }

  findAll() {
    const rows = this.db.prepare('SELECT * FROM analytics_revenue_records ORDER BY retrieved_at DESC').all();
    return rows.map((r) => this._mapRow(r));
  }

  _mapRow(row) {
    return {
      measurement_id: row.measurement_id,
      scope: row.scope,
      scope_ref: row.scope_ref,
      period: JSON.parse(row.period),
      source_ref: row.source_ref,
      retrieved_at: row.retrieved_at,
      metrics: JSON.parse(row.metrics),
      currency: row.currency,
      completeness: row.completeness,
    };
  }
}
