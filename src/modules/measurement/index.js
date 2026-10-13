/**
 * Measurement and Analytics Importer Boundary
 * References: ENTITY-010, CONTRACT-010, RULE-040, INV-013
 */

import { generateId } from '../../core/utils.js';
import { ValidationError } from '../../core/errors.js';
import { MEASUREMENT_SCOPE } from '../../core/constants.js';

export class MeasurementImporter {
  constructor({ measurementRepo, eventRepo }) {
    this.measurementRepo = measurementRepo;
    this.eventRepo = eventRepo;
  }

  importObservation({ scope, scopeRef = null, period, sourceRef, metrics, currency = 'USD', completeness }) {
    if (!scope || !period || !sourceRef || !completeness) {
      throw new ValidationError('Missing required fields for measurement import');
    }

    if (!Object.values(MEASUREMENT_SCOPE).includes(scope)) {
      throw new ValidationError(`Invalid measurement scope: ${scope}`);
    }

    const measurementId = generateId('meas');
    const record = this.measurementRepo.create({
      measurement_id: measurementId,
      scope,
      scopeRef,
      period,
      source_ref: sourceRef,
      metrics: metrics || {},
      currency,
      completeness,
    });

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'MEASUREMENT_RECORDED',
        stage: 'measurement',
        outcome: 'RECORDED',
        related_refs: { measurementId: record.measurement_id, scopeRef },
        safe_details: { scope, sourceRef, completeness },
      });
    }

    return record;
  }

  getUnavailableObservationPlaceholder({ scope = MEASUREMENT_SCOPE.SITE, reason = 'Analytics and ad reporting credentials not configured' }) {
    return {
      status: 'UNAVAILABLE',
      scope,
      reason,
      retrieved_at: new Date().toISOString(),
    };
  }
}
