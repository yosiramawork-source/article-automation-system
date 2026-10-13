/**
 * Candidate Repository
 * Handles ENTITY-001 Topic Candidate persistence and invariants (INV-001, INV-002)
 */

import { ValidationError } from '../../core/errors.js';
import { CANDIDATE_STATUS } from '../../core/constants.js';

export class CandidateRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(candidate) {
    if (!candidate.candidate_id || !candidate.topic || !candidate.dedupe_key) {
      throw new ValidationError('Missing required fields for topic candidate', { candidate });
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO topic_candidates (
        candidate_id, topic, category, language, target_market,
        discovery, opportunity_inputs, ranking, dedupe_key,
        related_candidate_ids, candidate_status, decision_reason,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      candidate.candidate_id,
      candidate.topic,
      candidate.category || null,
      candidate.language || 'en',
      candidate.target_market || 'US',
      JSON.stringify(candidate.discovery || { origin: 'unknown', discovered_at: now }),
      candidate.opportunity_inputs ? JSON.stringify(candidate.opportunity_inputs) : null,
      candidate.ranking ? JSON.stringify(candidate.ranking) : null,
      candidate.dedupe_key,
      candidate.related_candidate_ids ? JSON.stringify(candidate.related_candidate_ids) : null,
      candidate.candidate_status || CANDIDATE_STATUS.DISCOVERED,
      candidate.decision_reason || null,
      candidate.created_at || now,
      candidate.updated_at || now
    );

    return this.findById(candidate.candidate_id);
  }

  findById(candidateId) {
    const row = this.db.prepare('SELECT * FROM topic_candidates WHERE candidate_id = ?').get(candidateId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findByDedupeKey(dedupeKey) {
    const rows = this.db.prepare('SELECT * FROM topic_candidates WHERE dedupe_key = ?').all(dedupeKey);
    return rows.map((r) => this._mapRow(r));
  }

  findAll(filter = {}) {
    let sql = 'SELECT * FROM topic_candidates';
    const params = [];
    if (filter.status) {
      sql += ' WHERE candidate_status = ?';
      params.push(filter.status);
    } else if (filter.statuses && Array.isArray(filter.statuses) && filter.statuses.length > 0) {
      const placeholders = filter.statuses.map(() => '?').join(', ');
      sql += ` WHERE candidate_status IN (${placeholders})`;
      params.push(...filter.statuses);
    }
    sql += ' ORDER BY created_at ASC';
    const rows = this.db.prepare(sql).all(...params);
    return rows.map((r) => this._mapRow(r));
  }

  updateStatus(candidateId, status, decisionReason = null) {
    if (!Object.values(CANDIDATE_STATUS).includes(status)) {
      throw new ValidationError(`Invalid candidate status: ${status}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE topic_candidates
      SET candidate_status = ?, decision_reason = ?, updated_at = ?
      WHERE candidate_id = ?
    `);

    stmt.run(status, decisionReason, now, candidateId);
    return this.findById(candidateId);
  }

  updateRanking(candidateId, ranking) {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE topic_candidates
      SET ranking = ?, updated_at = ?
      WHERE candidate_id = ?
    `);
    stmt.run(JSON.stringify(ranking), now, candidateId);
    return this.findById(candidateId);
  }

  _mapRow(row) {
    return {
      candidate_id: row.candidate_id,
      topic: row.topic,
      category: row.category,
      language: row.language,
      target_market: row.target_market,
      discovery: JSON.parse(row.discovery),
      opportunity_inputs: row.opportunity_inputs ? JSON.parse(row.opportunity_inputs) : null,
      ranking: row.ranking ? JSON.parse(row.ranking) : null,
      dedupe_key: row.dedupe_key,
      related_candidate_ids: row.related_candidate_ids ? JSON.parse(row.related_candidate_ids) : [],
      candidate_status: row.candidate_status,
      decision_reason: row.decision_reason,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }
}
