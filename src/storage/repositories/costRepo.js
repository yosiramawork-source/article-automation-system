/**
 * Usage Cost Repository
 * Handles ENTITY-009 Usage Cost Record (INV-013, RULE-040)
 */

import { ValidationError } from '../../core/errors.js';
import { VALUE_KIND } from '../../core/constants.js';

export class CostRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(record) {
    if (!record.usage_cost_id || !record.provider_ref || !record.operation_type || !record.value_kind || !record.source) {
      throw new ValidationError('Missing required fields for usage cost record', { record });
    }

    if (!Object.values(VALUE_KIND).includes(record.value_kind)) {
      throw new ValidationError(`Invalid value kind: ${record.value_kind}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO usage_cost_records (
        usage_cost_id, job_id, provider_ref, operation_type,
        usage_amount, cost_amount, currency, value_kind,
        observed_at, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      record.usage_cost_id,
      record.job_id || null,
      record.provider_ref,
      record.operation_type,
      record.usage_amount ?? null,
      record.cost_amount ?? null,
      record.currency || 'USD',
      record.value_kind,
      record.observed_at || now,
      record.source
    );

    return this.findById(record.usage_cost_id);
  }

  findById(id) {
    const row = this.db.prepare('SELECT * FROM usage_cost_records WHERE usage_cost_id = ?').get(id);
    if (!row) return null;
    return this._mapRow(row);
  }

  findAll() {
    const rows = this.db.prepare('SELECT * FROM usage_cost_records ORDER BY observed_at DESC').all();
    return rows.map((r) => this._mapRow(r));
  }

  getTotalCost(periodStart = null) {
    let sql = "SELECT SUM(cost_amount) as total, currency, value_kind FROM usage_cost_records WHERE cost_amount IS NOT NULL";
    const params = [];
    if (periodStart) {
      sql += " AND observed_at >= ?";
      params.push(periodStart);
    }
    sql += " GROUP BY currency, value_kind";
    return this.db.prepare(sql).all(...params);
  }

  _mapRow(row) {
    return {
      usage_cost_id: row.usage_cost_id,
      job_id: row.job_id,
      provider_ref: row.provider_ref,
      operation_type: row.operation_type,
      usage_amount: row.usage_amount,
      cost_amount: row.cost_amount,
      currency: row.currency,
      value_kind: row.value_kind,
      observed_at: row.observed_at,
      source: row.source,
    };
  }
}
