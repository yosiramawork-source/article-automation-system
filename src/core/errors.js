/**
 * Error Taxonomy and Classification
 * Defined in design.md section 7 and rules.md
 */

export class DomainError extends Error {
  constructor(message, classification = 'INTERNAL_ERROR', details = {}) {
    super(message);
    this.name = this.constructor.name;
    this.classification = classification;
    this.details = details;
    this.occurredAt = new Date().toISOString();
  }
}

export class ValidationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'VALIDATION_ERROR', details);
  }
}

export class SourceVerificationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'SOURCE_VERIFICATION_ERROR', details);
  }
}

export class GenerationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'GENERATION_ERROR', details);
  }
}

export class QualityGateError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'QUALITY_GATE_ERROR', details);
  }
}

export class RateLimitError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'RATE_LIMIT_ERROR', details);
  }
}

export class TimeoutError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'TIMEOUT_ERROR', details);
  }
}

export class AuthenticationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'AUTHENTICATION_ERROR', details);
  }
}

export class ConfigurationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'CONFIGURATION_ERROR', details);
  }
}

export class PersistenceError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'PERSISTENCE_ERROR', details);
  }
}

export class PublicationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'PUBLICATION_ERROR', details);
  }
}

export class ReconciliationError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'RECONCILIATION_ERROR', details);
  }
}

export class ExternalServerError extends DomainError {
  constructor(message, details = {}) {
    super(message, 'EXTERNAL_SERVER_ERROR', details);
  }
}

export function classifyError(error) {
  if (error instanceof DomainError) {
    return error.classification;
  }
  if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND') {
    return 'TIMEOUT_ERROR';
  }
  return 'INTERNAL_ERROR';
}
