/**
 * Quality Gate Repository
 * Handles ENTITY-005 Quality Gate Result persistence (INV-003, INV-008, INV-009)
 */

import { ValidationError } from '../../core/errors.js';
import { GATE_DECISION } from '../../core/constants.js';

export class GateRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(result) {
    if (!result.gate_result_id || !result.article_version_id || !result.checks || !result.decision) {
      throw new ValidationError('Missing required fields for quality gate result', { result });
    }

    if (!Object.values(GATE_DECISION).includes(result.decision)) {
      throw new ValidationError(`Invalid gate decision: ${result.decision}`);
    }

    // Physical enforcement of INV-009:
    // If any mandatory check failed, decision CANNOT be PASS, regardless of aggregate score
    const hasMandatoryFailure = result.checks.some(
      (c) => c.mandatory && c.outcome !== 'PASS'
    );
    if (hasMandatoryFailure && result.decision === GATE_DECISION.PASS) {
      throw new ValidationError('INV-009 Violation: Cannot assign PASS when a mandatory check failed');
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO quality_gate_results (
        gate_result_id, article_version_id, gate_run_at,
        check_set_version, checks, decision, aggregate_score,
        finding_summary, prior_gate_result_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      result.gate_result_id,
      result.article_version_id,
      result.gate_run_at || now,
      result.check_set_version || 'v1',
      JSON.stringify(result.checks),
      result.decision,
      result.aggregate_score ?? null,
      result.finding_summary || 'Gate evaluation completed',
      result.prior_gate_result_id || null
    );

    return this.findById(result.gate_result_id);
  }

  findById(gateResultId) {
    const row = this.db.prepare('SELECT * FROM quality_gate_results WHERE gate_result_id = ?').get(gateResultId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findLatestByVersionId(versionId) {
    const row = this.db.prepare(`
      SELECT * FROM quality_gate_results
      WHERE article_version_id = ?
      ORDER BY gate_run_at DESC
      LIMIT 1
    `).get(versionId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findAllByVersionId(versionId) {
    const rows = this.db.prepare(`
      SELECT * FROM quality_gate_results
      WHERE article_version_id = ?
      ORDER BY gate_run_at ASC
    `).all(versionId);
    return rows.map((r) => this._mapRow(r));
  }

  _mapRow(row) {
    return {
      gate_result_id: row.gate_result_id,
      article_version_id: row.article_version_id,
      gate_run_at: row.gate_run_at,
      check_set_version: row.check_set_version,
      checks: JSON.parse(row.checks),
      decision: row.decision,
      aggregate_score: row.aggregate_score,
      finding_summary: row.finding_summary,
      prior_gate_result_id: row.prior_gate_result_id,
    };
  }
}
