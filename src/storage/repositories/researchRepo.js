/**
 * Research Repository
 * Handles ENTITY-002 Research Record persistence and evidence traceability (INV-001, INV-007)
 */

import { ValidationError } from '../../core/errors.js';
import { VERIFICATION_STATUS } from '../../core/constants.js';

export class ResearchRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(record) {
    if (!record.research_id || !record.candidate_id || !record.source || !record.evidence_items) {
      throw new ValidationError('Missing required fields for research record', { record });
    }

    if (!Object.values(VERIFICATION_STATUS).includes(record.verification_status)) {
      throw new ValidationError(`Invalid verification status: ${record.verification_status}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO research_records (
        research_id, candidate_id, source, evidence_items,
        verification_status, risk_context, conflicts, gaps, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      record.research_id,
      record.candidate_id,
      JSON.stringify(record.source),
      JSON.stringify(record.evidence_items),
      record.verification_status,
      record.risk_context ? JSON.stringify(record.risk_context) : null,
      JSON.stringify(record.conflicts || []),
      JSON.stringify(record.gaps || []),
      record.reviewed_at || now
    );

    return this.findById(record.research_id);
  }

  findById(researchId) {
    const row = this.db.prepare('SELECT * FROM research_records WHERE research_id = ?').get(researchId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findByCandidateId(candidateId) {
    const rows = this.db.prepare('SELECT * FROM research_records WHERE candidate_id = ? ORDER BY reviewed_at DESC').all(candidateId);
    return rows.map((r) => this._mapRow(r));
  }

  _mapRow(row) {
    return {
      research_id: row.research_id,
      candidate_id: row.candidate_id,
      source: JSON.parse(row.source),
      evidence_items: JSON.parse(row.evidence_items),
      verification_status: row.verification_status,
      risk_context: row.risk_context ? JSON.parse(row.risk_context) : null,
      conflicts: JSON.parse(row.conflicts),
      gaps: JSON.parse(row.gaps),
      reviewed_at: row.reviewed_at,
    };
  }
}
