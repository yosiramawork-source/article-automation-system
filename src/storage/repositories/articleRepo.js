/**
 * Article & Version Repository
 * Handles ENTITY-003 Article and ENTITY-004 Article Version (INV-001, INV-003, INV-007, INV-008)
 */

import { ValidationError } from '../../core/errors.js';
import { EDITORIAL_STATUS } from '../../core/constants.js';
import { sha256 } from '../../core/utils.js';

export class ArticleRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  createArticle(article) {
    if (!article.article_id || !article.candidate_id) {
      throw new ValidationError('Missing required fields for article', { article });
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO articles (
        article_id, candidate_id, editorial_status,
        current_version_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      article.article_id,
      article.candidate_id,
      article.editorial_status || EDITORIAL_STATUS.DRAFT,
      article.current_version_id || null,
      article.created_at || now,
      article.updated_at || now
    );

    return this.findArticleById(article.article_id);
  }

  createVersion(version) {
    if (!version.article_version_id || !version.article_id || !version.title || !version.body) {
      throw new ValidationError('Missing required fields for article version', { version });
    }

    // Determine monotonic version number if not provided
    let versionNumber = version.version_number;
    if (!versionNumber) {
      const maxRow = this.db.prepare('SELECT MAX(version_number) as max_v FROM article_versions WHERE article_id = ?').get(version.article_id);
      versionNumber = (maxRow?.max_v || 0) + 1;
    }

    const fingerprint = version.content_fingerprint || sha256(`${version.title.trim()}:${version.body.trim()}`);
    const now = new Date().toISOString();

    return this.db.transaction((db) => {
      const insertVersion = db.prepare(`
        INSERT INTO article_versions (
          article_version_id, article_id, version_number, title, slug,
          body, language, category, research_refs, content_fingerprint,
          change_summary, material_change, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      insertVersion.run(
        version.article_version_id,
        version.article_id,
        versionNumber,
        version.title,
        version.slug || null,
        version.body,
        version.language || 'en',
        version.category || null,
        JSON.stringify(version.research_refs || []),
        fingerprint,
        version.change_summary || (versionNumber === 1 ? 'Initial draft' : `Revision v${versionNumber}`),
        version.material_change === false ? 0 : 1,
        version.created_at || now
      );

      // Update article's current_version_id and status to READY_FOR_GATE if draft
      const updateArticle = db.prepare(`
        UPDATE articles
        SET current_version_id = ?, updated_at = ?
        WHERE article_id = ?
      `);
      updateArticle.run(version.article_version_id, now, version.article_id);

      return this.findVersionById(version.article_version_id);
    });
  }

  findArticleById(articleId) {
    const row = this.db.prepare('SELECT * FROM articles WHERE article_id = ?').get(articleId);
    if (!row) return null;
    return this._mapArticleRow(row);
  }

  findArticleByCandidateId(candidateId) {
    const row = this.db.prepare('SELECT * FROM articles WHERE candidate_id = ?').get(candidateId);
    if (!row) return null;
    return this._mapArticleRow(row);
  }

  findVersionById(versionId) {
    const row = this.db.prepare('SELECT * FROM article_versions WHERE article_version_id = ?').get(versionId);
    if (!row) return null;
    return this._mapVersionRow(row);
  }

  findVersionsByArticleId(articleId) {
    const rows = this.db.prepare('SELECT * FROM article_versions WHERE article_id = ? ORDER BY version_number ASC').all(articleId);
    return rows.map((r) => this._mapVersionRow(r));
  }

  findVersionsByFingerprintExcludingArticle(contentFingerprint, articleId) {
    const rows = this.db.prepare(`
      SELECT * FROM article_versions
      WHERE content_fingerprint = ? AND article_id != ?
    `).all(contentFingerprint, articleId);
    return rows.map((r) => this._mapVersionRow(r));
  }

  updateEditorialStatus(articleId, status) {
    if (!Object.values(EDITORIAL_STATUS).includes(status)) {
      throw new ValidationError(`Invalid editorial status: ${status}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE articles
      SET editorial_status = ?, updated_at = ?
      WHERE article_id = ?
    `);
    stmt.run(status, now, articleId);
    return this.findArticleById(articleId);
  }

  _mapArticleRow(row) {
    return {
      article_id: row.article_id,
      candidate_id: row.candidate_id,
      editorial_status: row.editorial_status,
      current_version_id: row.current_version_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  _mapVersionRow(row) {
    return {
      article_version_id: row.article_version_id,
      article_id: row.article_id,
      version_number: row.version_number,
      title: row.title,
      slug: row.slug,
      body: row.body,
      language: row.language,
      category: row.category,
      research_refs: JSON.parse(row.research_refs),
      content_fingerprint: row.content_fingerprint,
      change_summary: row.change_summary,
      material_change: Boolean(row.material_change),
      created_at: row.created_at,
    };
  }
}
