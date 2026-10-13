-- SQLite Schema for Mesin Artikel Otomatis V1
-- Entities 001 through 010 with referential integrity and strict invariants

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS topic_candidates (
  candidate_id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  category TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  target_market TEXT NOT NULL DEFAULT 'US',
  discovery JSON NOT NULL,
  opportunity_inputs JSON,
  ranking JSON,
  dedupe_key TEXT NOT NULL,
  related_candidate_ids JSON,
  candidate_status TEXT NOT NULL CHECK (candidate_status IN ('DISCOVERED', 'EVALUATED', 'SELECTED', 'SKIPPED', 'HOLD')),
  decision_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_candidates_dedupe ON topic_candidates(dedupe_key);
CREATE INDEX IF NOT EXISTS idx_candidates_status ON topic_candidates(candidate_status);

CREATE TABLE IF NOT EXISTS research_records (
  research_id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES topic_candidates(candidate_id) ON DELETE RESTRICT,
  source JSON NOT NULL,
  evidence_items JSON NOT NULL,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('SUFFICIENT', 'INSUFFICIENT', 'CONFLICTING', 'UNAVAILABLE', 'STALE_REVIEW_NEEDED')),
  risk_context JSON,
  conflicts JSON,
  gaps JSON,
  reviewed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_research_candidate ON research_records(candidate_id);

CREATE TABLE IF NOT EXISTS articles (
  article_id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL REFERENCES topic_candidates(candidate_id) ON DELETE RESTRICT,
  editorial_status TEXT NOT NULL CHECK (editorial_status IN ('DRAFT', 'READY_FOR_GATE', 'REVISION_REQUIRED', 'APPROVED_FOR_PUBLICATION', 'HOLD')),
  current_version_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_articles_candidate ON articles(candidate_id);
CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(editorial_status);

CREATE TABLE IF NOT EXISTS article_versions (
  article_version_id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(article_id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  title TEXT NOT NULL,
  slug TEXT,
  body TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  category TEXT,
  research_refs JSON NOT NULL,
  content_fingerprint TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  material_change INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(article_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_versions_article ON article_versions(article_id);
CREATE INDEX IF NOT EXISTS idx_versions_fingerprint ON article_versions(content_fingerprint);

CREATE TABLE IF NOT EXISTS quality_gate_results (
  gate_result_id TEXT PRIMARY KEY,
  article_version_id TEXT NOT NULL REFERENCES article_versions(article_version_id) ON DELETE RESTRICT,
  gate_run_at TEXT NOT NULL,
  check_set_version TEXT NOT NULL,
  checks JSON NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('PASS', 'RETRY', 'HOLD')),
  aggregate_score REAL,
  finding_summary TEXT NOT NULL,
  prior_gate_result_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_gate_version ON quality_gate_results(article_version_id);
CREATE INDEX IF NOT EXISTS idx_gate_decision ON quality_gate_results(decision);

CREATE TABLE IF NOT EXISTS pipeline_jobs (
  job_id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL CHECK (job_type IN ('DISCOVERY', 'RANKING', 'RESEARCH', 'GENERATION', 'QUALITY_GATE', 'REPAIR', 'PUBLICATION', 'RECONCILIATION', 'REPORTING')),
  subject_refs JSON NOT NULL,
  job_status TEXT NOT NULL CHECK (job_status IN ('PENDING', 'CLAIMED', 'RUNNING', 'DEFERRED', 'SUCCEEDED', 'FAILED', 'HOLD')),
  stage TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1 AND attempt_count <= 4),
  max_attempts INTEGER NOT NULL DEFAULT 4 CHECK (max_attempts = 4),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0 AND retry_count <= 3),
  checkpoint_refs JSON,
  dedupe_key TEXT NOT NULL,
  idempotency_key TEXT,
  lease_or_claim JSON,
  last_error JSON,
  next_eligible_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON pipeline_jobs(job_status);
CREATE INDEX IF NOT EXISTS idx_jobs_dedupe ON pipeline_jobs(dedupe_key);

CREATE TABLE IF NOT EXISTS publication_records (
  publication_id TEXT PRIMARY KEY,
  article_version_id TEXT NOT NULL REFERENCES article_versions(article_version_id) ON DELETE RESTRICT,
  job_id TEXT NOT NULL REFERENCES pipeline_jobs(job_id) ON DELETE RESTRICT,
  target_site_ref TEXT NOT NULL,
  operation_key TEXT NOT NULL UNIQUE,
  request_status TEXT NOT NULL CHECK (request_status IN ('NOT_STARTED', 'IN_FLIGHT', 'RESPONSE_RECORDED', 'FAILED', 'UNKNOWN')),
  wordpress_post_id TEXT,
  wordpress_status TEXT NOT NULL CHECK (wordpress_status IN ('UNKNOWN', 'NOT_FOUND', 'DRAFT', 'SCHEDULED', 'PUBLISHED', 'OTHER', 'ERROR')),
  reconciliation_status TEXT NOT NULL CHECK (reconciliation_status IN ('NOT_REQUIRED', 'PENDING', 'RESOLVED', 'UNRESOLVED')),
  request_at TEXT,
  response_at TEXT,
  confirmed_at TEXT,
  response_summary JSON,
  error JSON,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pub_version ON publication_records(article_version_id);
CREATE INDEX IF NOT EXISTS idx_pub_operation ON publication_records(operation_key);

CREATE TABLE IF NOT EXISTS execution_events (
  event_id TEXT PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'ERROR', 'CRITICAL')),
  event_type TEXT NOT NULL,
  stage TEXT NOT NULL,
  outcome TEXT NOT NULL,
  related_refs JSON NOT NULL,
  attempt INTEGER,
  safe_details JSON NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_occurred ON execution_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_events_type ON execution_events(event_type);

CREATE TABLE IF NOT EXISTS usage_cost_records (
  usage_cost_id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES pipeline_jobs(job_id) ON DELETE SET NULL,
  provider_ref TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  usage_amount REAL,
  cost_amount REAL,
  currency TEXT NOT NULL DEFAULT 'USD',
  value_kind TEXT NOT NULL CHECK (value_kind IN ('ACTUAL', 'ESTIMATED', 'UNAVAILABLE')),
  observed_at TEXT NOT NULL,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_revenue_records (
  measurement_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('ARTICLE', 'CATEGORY', 'SITE', 'OTHER')),
  scope_ref TEXT,
  period JSON NOT NULL,
  source_ref TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  metrics JSON NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  completeness TEXT NOT NULL
);
