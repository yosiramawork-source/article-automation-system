/**
 * Core Constants and Enums for Mesin Artikel Otomatis V1
 * Directly mapped from document contex/schema.md and rules.md
 */

export const CANDIDATE_STATUS = Object.freeze({
  DISCOVERED: 'DISCOVERED',
  EVALUATED: 'EVALUATED',
  SELECTED: 'SELECTED',
  SKIPPED: 'SKIPPED',
  HOLD: 'HOLD',
});

export const EDITORIAL_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  READY_FOR_GATE: 'READY_FOR_GATE',
  REVISION_REQUIRED: 'REVISION_REQUIRED',
  APPROVED_FOR_PUBLICATION: 'APPROVED_FOR_PUBLICATION',
  HOLD: 'HOLD',
});

export const GATE_DECISION = Object.freeze({
  PASS: 'PASS',
  RETRY: 'RETRY',
  HOLD: 'HOLD',
});

export const JOB_TYPE = Object.freeze({
  DISCOVERY: 'DISCOVERY',
  RANKING: 'RANKING',
  RESEARCH: 'RESEARCH',
  GENERATION: 'GENERATION',
  QUALITY_GATE: 'QUALITY_GATE',
  REPAIR: 'REPAIR',
  PUBLICATION: 'PUBLICATION',
  RECONCILIATION: 'RECONCILIATION',
  REPORTING: 'REPORTING',
});

export const JOB_STATUS = Object.freeze({
  PENDING: 'PENDING',
  CLAIMED: 'CLAIMED',
  RUNNING: 'RUNNING',
  DEFERRED: 'DEFERRED',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  HOLD: 'HOLD',
});

export const REQUEST_STATUS = Object.freeze({
  NOT_STARTED: 'NOT_STARTED',
  IN_FLIGHT: 'IN_FLIGHT',
  RESPONSE_RECORDED: 'RESPONSE_RECORDED',
  FAILED: 'FAILED',
  UNKNOWN: 'UNKNOWN',
});

export const WORDPRESS_STATUS = Object.freeze({
  UNKNOWN: 'UNKNOWN',
  NOT_FOUND: 'NOT_FOUND',
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  PUBLISHED: 'PUBLISHED',
  OTHER: 'OTHER',
  ERROR: 'ERROR',
});

export const RECONCILIATION_STATUS = Object.freeze({
  NOT_REQUIRED: 'NOT_REQUIRED',
  PENDING: 'PENDING',
  RESOLVED: 'RESOLVED',
  UNRESOLVED: 'UNRESOLVED',
});

export const VERIFICATION_STATUS = Object.freeze({
  SUFFICIENT: 'SUFFICIENT',
  INSUFFICIENT: 'INSUFFICIENT',
  CONFLICTING: 'CONFLICTING',
  UNAVAILABLE: 'UNAVAILABLE',
  STALE_REVIEW_NEEDED: 'STALE_REVIEW_NEEDED',
});

export const VALUE_KIND = Object.freeze({
  ACTUAL: 'ACTUAL',
  ESTIMATED: 'ESTIMATED',
  UNAVAILABLE: 'UNAVAILABLE',
});

export const MEASUREMENT_SCOPE = Object.freeze({
  ARTICLE: 'ARTICLE',
  CATEGORY: 'CATEGORY',
  SITE: 'SITE',
  OTHER: 'OTHER',
});

export const EVENT_SEVERITY = Object.freeze({
  INFO: 'INFO',
  WARN: 'WARN',
  ERROR: 'ERROR',
  CRITICAL: 'CRITICAL',
});

export const ATTEMPT_RULES = Object.freeze({
  INITIAL_ATTEMPT: 1,
  MAX_RETRIES: 3,
  MAX_ATTEMPTS: 4,
  FORBIDDEN_ATTEMPT: 5,
});

export const MANDATORY_CHECKS = Object.freeze([
  'source_traceability',
  'accuracy_consistency',
  'value_originality',
  'headline_policy_risk',
  'technical_readiness',
]);
