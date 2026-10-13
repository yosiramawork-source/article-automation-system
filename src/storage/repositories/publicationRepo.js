/**
 * Publication Repository
 * Handles ENTITY-007 Publication Record (INV-004, INV-005, INV-012, STATUS-005, STATUS-006)
 */

import { ValidationError, DomainError } from '../../core/errors.js';
import { REQUEST_STATUS, WORDPRESS_STATUS, RECONCILIATION_STATUS } from '../../core/constants.js';

export class PublicationRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  create(record) {
    if (!record.publication_id || !record.article_version_id || !record.job_id || !record.operation_key) {
      throw new ValidationError('Missing required fields for publication record', { record });
    }

    // Check if operation_key already exists
    const existing = this.findByOperationKey(record.operation_key);
    if (existing) {
      throw new DomainError(`Publication record already exists with operation key: ${record.operation_key}`, 'DUPLICATE_OPERATION_KEY', {
        existingPublicationId: existing.publication_id,
      });
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO publication_records (
        publication_id, article_version_id, job_id, target_site_ref,
        operation_key, request_status, wordpress_post_id, wordpress_status,
        reconciliation_status, request_at, response_at, confirmed_at,
        response_summary, error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      record.publication_id,
      record.article_version_id,
      record.job_id,
      record.target_site_ref || 'wordpress_test_site',
      record.operation_key,
      record.request_status || REQUEST_STATUS.NOT_STARTED,
      record.wordpress_post_id || null,
      record.wordpress_status || WORDPRESS_STATUS.UNKNOWN,
      record.reconciliation_status || RECONCILIATION_STATUS.NOT_REQUIRED,
      record.request_at || null,
      record.response_at || null,
      record.confirmed_at || null,
      record.response_summary ? JSON.stringify(record.response_summary) : null,
      record.error ? JSON.stringify(record.error) : null,
      record.created_at || now,
      record.updated_at || now
    );

    return this.findById(record.publication_id);
  }

  findById(publicationId) {
    const row = this.db.prepare('SELECT * FROM publication_records WHERE publication_id = ?').get(publicationId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findByOperationKey(operationKey) {
    const row = this.db.prepare('SELECT * FROM publication_records WHERE operation_key = ?').get(operationKey);
    if (!row) return null;
    return this._mapRow(row);
  }

  findByVersionId(versionId) {
    const rows = this.db.prepare('SELECT * FROM publication_records WHERE article_version_id = ?').all(versionId);
    return rows.map((r) => this._mapRow(r));
  }

  findAll() {
    const rows = this.db.prepare('SELECT * FROM publication_records ORDER BY created_at ASC').all();
    return rows.map((r) => this._mapRow(r));
  }

  updateDispatchIntent(publicationId) {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE publication_records
      SET request_status = 'IN_FLIGHT', request_at = ?, updated_at = ?
      WHERE publication_id = ?
    `);
    stmt.run(now, now, publicationId);
    return this.findById(publicationId);
  }

  recordResponse(publicationId, options = {}) {
    const {
      requestStatus,
      request_status,
      wordpressStatus,
      wordpress_status,
      reconciliationStatus,
      reconciliation_status,
      wordpressPostId = null,
      wordpress_post_id = null,
      responseSummary = null,
      response_summary = null,
      error = null,
    } = options;

    const rStatus = requestStatus || request_status || REQUEST_STATUS.NOT_STARTED;
    const wpStatus = wordpressStatus || wordpress_status || WORDPRESS_STATUS.UNKNOWN;
    const rcStatus = reconciliationStatus || reconciliation_status || RECONCILIATION_STATUS.NOT_REQUIRED;
    const wpPostId = wordpressPostId || wordpress_post_id || null;
    const respSummary = responseSummary || response_summary || null;

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE publication_records
      SET request_status = ?,
          wordpress_status = ?,
          reconciliation_status = ?,
          wordpress_post_id = COALESCE(?, wordpress_post_id),
          response_summary = COALESCE(?, response_summary),
          error = COALESCE(?, error),
          response_at = ?,
          updated_at = ?
      WHERE publication_id = ?
    `);

    stmt.run(
      rStatus,
      wpStatus,
      rcStatus,
      wpPostId,
      respSummary ? JSON.stringify(respSummary) : null,
      error ? JSON.stringify(error) : null,
      now,
      now,
      publicationId
    );

    return this.findById(publicationId);
  }

  confirmPublication(publicationId, wordpressPostId, confirmedAt = null) {
    const now = confirmedAt || new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE publication_records
      SET wordpress_post_id = ?,
          wordpress_status = 'PUBLISHED',
          reconciliation_status = 'RESOLVED',
          confirmed_at = ?,
          updated_at = ?
      WHERE publication_id = ?
    `);
    stmt.run(wordpressPostId, now, now, publicationId);
    return this.findById(publicationId);
  }

  confirmScheduledPublication(publicationId, wordpressPostId, confirmedAt = null) {
    const now = confirmedAt || new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE publication_records
      SET wordpress_post_id = ?,
          wordpress_status = 'SCHEDULED',
          reconciliation_status = 'RESOLVED',
          confirmed_at = ?,
          updated_at = ?
      WHERE publication_id = ?
    `);
    stmt.run(wordpressPostId, now, now, publicationId);
    return this.findById(publicationId);
  }

  confirmDraftPublication(publicationId, wordpressPostId, confirmedAt = null) {
    const now = confirmedAt || new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE publication_records
      SET wordpress_post_id = ?,
          wordpress_status = 'DRAFT',
          reconciliation_status = 'RESOLVED',
          confirmed_at = ?,
          updated_at = ?
      WHERE publication_id = ?
    `);
    stmt.run(wordpressPostId, now, now, publicationId);
    return this.findById(publicationId);
  }

  _mapRow(row) {
    return {
      publication_id: row.publication_id,
      article_version_id: row.article_version_id,
      job_id: row.job_id,
      target_site_ref: row.target_site_ref,
      operation_key: row.operation_key,
      request_status: row.request_status,
      wordpress_post_id: row.wordpress_post_id,
      wordpress_status: row.wordpress_status,
      reconciliation_status: row.reconciliation_status,
      request_at: row.request_at,
      response_at: row.response_at,
      confirmed_at: row.confirmed_at,
      response_summary: row.response_summary ? JSON.parse(row.response_summary) : null,
      error: row.error ? JSON.parse(row.error) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }
}
