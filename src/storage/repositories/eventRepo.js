/**
 * Execution Event Repository
 * Handles ENTITY-008 Execution Event (INV-014, RULE-043, RULE-044)
 */

import { ValidationError } from '../../core/errors.js';
import { EVENT_SEVERITY } from '../../core/constants.js';
import { redactSecrets } from '../../core/utils.js';

export class EventRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  logEvent({ event_id, occurred_at, severity = 'INFO', event_type, stage, outcome, related_refs = {}, attempt = null, safe_details = {} }) {
    if (!event_id || !event_type || !stage || !outcome) {
      throw new ValidationError('Missing required fields for execution event');
    }

    if (!Object.values(EVENT_SEVERITY).includes(severity)) {
      throw new ValidationError(`Invalid event severity: ${severity}`);
    }

    // Physical enforcement of INV-014 / RULE-044: Redact secrets before storing!
    const sanitizedRefs = redactSecrets(related_refs);
    const sanitizedDetails = redactSecrets(safe_details);

    const now = occurred_at || new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO execution_events (
        event_id, occurred_at, severity, event_type, stage,
        outcome, related_refs, attempt, safe_details
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      event_id,
      now,
      severity,
      event_type,
      stage,
      outcome,
      JSON.stringify(sanitizedRefs),
      attempt,
      JSON.stringify(sanitizedDetails)
    );

    return this.findById(event_id);
  }

  findById(eventId) {
    const row = this.db.prepare('SELECT * FROM execution_events WHERE event_id = ?').get(eventId);
    if (!row) return null;
    return this._mapRow(row);
  }

  findAll(limit = 100) {
    const rows = this.db.prepare('SELECT * FROM execution_events ORDER BY occurred_at DESC LIMIT ?').all(limit);
    return rows.map((r) => this._mapRow(r));
  }

  findByEventType(eventType) {
    const rows = this.db.prepare('SELECT * FROM execution_events WHERE event_type = ? ORDER BY occurred_at ASC').all(eventType);
    return rows.map((r) => this._mapRow(r));
  }

  _mapRow(row) {
    return {
      event_id: row.event_id,
      occurred_at: row.occurred_at,
      severity: row.severity,
      event_type: row.event_type,
      stage: row.stage,
      outcome: row.outcome,
      related_refs: JSON.parse(row.related_refs),
      attempt: row.attempt,
      safe_details: JSON.parse(row.safe_details),
    };
  }
}
