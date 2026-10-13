# Logical Data Schema — Mesin Artikel Otomatis V1

## 1. Document Purpose and Status

**Status:** Logical schema baseline for review.  
This is a technology-neutral contract for data exchanged and retained by V1. It does not prescribe a database, index, API endpoint, ORM, migration tool, or secret store. References use `prd.md` and `rules.md` IDs that existed when this document was prepared.

## 2. Source of Truth and Dependencies

Priority is approved business decisions, `prd.md`, `rules.md`, this logical schema, then later technical design. `prd.md` supplies FR/NFR/QCR/AC; `rules.md` supplies `RULE-*`. If a later implementation cannot maintain an invariant here, it must open a conflict rather than redefine status semantics.

## 3. Schema Design Principles

| ID | Principle |
|---|---|
| SD-001 | Retain only data that serves pipeline operation, evidence traceability, quality, recovery, publication, cost/measurement, audit, or debugging. |
| SD-002 | Keep candidates, research, article versions, gate outcomes, jobs, publication operations, execution events, usage/cost, and business observations conceptually separate. |
| SD-003 | Keep internal job state distinct from editorial/gate state and known WordPress state. |
| SD-004 | Persist stable identity, last valid state, attempts, checkpoints, and safe error context so a restart need not redo all work. |
| SD-005 | Differentiate entity ID, deduplication key, idempotency key, job ID, and external WordPress ID. |
| SD-006 | Use logical scalar/object/list/time types. Physical mapping is an `OPEN_DECISION`. |
| SD-007 | Do not store credentials, access tokens, passwords, or secrets in article, research, metric, or ordinary log records. |

## 4. Entity Relationship Overview

```mermaid
erDiagram
  TOPIC_CANDIDATE ||--o{ RESEARCH_RECORD : informs
  TOPIC_CANDIDATE ||--o{ ARTICLE : originates
  ARTICLE ||--o{ ARTICLE_VERSION : contains
  ARTICLE_VERSION ||--o{ QUALITY_GATE_RESULT : evaluated_by
  ARTICLE_VERSION ||--o{ PUBLICATION_RECORD : offered_for
  PIPELINE_JOB }o--|| TOPIC_CANDIDATE : processes
  PIPELINE_JOB }o--o| ARTICLE_VERSION : processes
  PIPELINE_JOB }o--o| PUBLICATION_RECORD : executes
  PIPELINE_JOB ||--o{ EXECUTION_EVENT : emits
  PIPELINE_JOB ||--o{ USAGE_COST_RECORD : incurs
  ARTICLE ||--o{ ANALYTICS_REVENUE_RECORD : attributed_when_available
```

The arrows represent logical references, not a mandated relational implementation. Research may support more than one article version only through explicit claim/evidence links; it is not implicitly current forever.

## 5. Entity Definitions

| ID | Entity | Purpose | Principal relationships | Trace |
|---|---|---|---|---|
| ENTITY-001 | Topic Candidate | A discovered opportunity before publication eligibility is known. | research, article, job | FR-001–004; RULE-001–006 |
| ENTITY-002 | Research Record | Traceable source/evidence and verification findings. | candidate; optional article/version claim link | FR-005; RULE-007–010 |
| ENTITY-003 | Article | Stable editorial identity rooted in one candidate. | versions, metrics | FR-006–007; RULE-011–018 |
| ENTITY-004 | Article Version | Immutable-or-equivalent revision snapshot submitted to gate/publication. | article, gate result, publication | FR-007–011; RULE-017 |
| ENTITY-005 | Quality Gate Result | One gate outcome for one article version and one check set. | version, job/event | FR-008–010; RULE-019–024 |
| ENTITY-006 | Pipeline Job | Persisted unit of work capable of deferral, claim, retry, and recovery. | candidate/version/publication/event/cost | FR-010, FR-014–015 |
| ENTITY-007 | Publication Record | Internal publication operation and externally observed WordPress state. | article version, job | FR-011–013; RULE-033–036 |
| ENTITY-008 | Execution Event | Safe structured audit/debug record of material execution events. | job and related entities | FR-015; RULE-043–045 |
| ENTITY-009 | Usage Cost Record | Provider usage/cost observation with actual/estimated distinction. | job; optional article/version | FR-016; RULE-040–042 |
| ENTITY-010 | Analytics Revenue Record | Retrieved business measurement at its truthful aggregation level. | optional article/category/site/period | FR-016 |

## 6. Field Definitions and Logical Types

Required fields are required for a valid record of the stated entity; optional fields are required only where their associated state/operation makes them meaningful. `id` values are stable opaque strings. `timestamp` means timezone-aware instant. `object` and `list` have the nested meaning stated below.

### ENTITY-001 — Topic Candidate

| Field | Type | Req. | Meaning / validation |
|---|---|---:|---|
| candidate_id | id | Yes | Stable internal identity. |
| topic | string | Yes | Core question/topic, not only a title. |
| category | string | No | Candidate category; not a permanent site-niche constraint. |
| language / target_market | string | Yes | Initially `en` / `US` per DEC-002. |
| discovery | object | Yes | Origin, context, and discovered_at; origin must be traceable enough to audit. |
| opportunity_inputs | object | No | Available signals and their provenance; absence is explicit, not inferred. |
| ranking | object | No | Relative rank/evaluation context; does not encode feasibility. |
| dedupe_key / related_candidate_ids | string / list[id] | Yes / No | Logical duplicate comparison key and recorded relations. |
| candidate_status | enum | Yes | `DISCOVERED`, `EVALUATED`, `SELECTED`, `SKIPPED`, or `HOLD`. |
| decision_reason | string | No | Required when skipped, held, merged, or selected. |

### ENTITY-002 — Research Record

| Field | Type | Req. | Meaning / validation |
|---|---|---:|---|
| research_id / candidate_id | id | Yes | Stable record and candidate reference. |
| source | object | Yes | URL, available title/publisher, accessed_at, and source identity metadata; no secret. |
| evidence_items | list[object] | Yes | Each maps a supported/contested claim to a bounded evidence summary; not fabricated quotation. |
| verification_status | enum | Yes | `SUFFICIENT`, `INSUFFICIENT`, `CONFLICTING`, `UNAVAILABLE`, or `STALE_REVIEW_NEEDED`. |
| risk_context | object | No | Claim/topic risk and verification rationale. |
| conflicts / gaps | list[object] | No | Material conflict or missing-evidence findings. |
| reviewed_at | timestamp | Yes | Last verification time. |

### ENTITY-003 — Article and ENTITY-004 — Article Version

| Field | Type | Req. | Meaning / validation |
|---|---|---:|---|
| article_id / candidate_id | id | Yes | Stable editorial identity and origin reference. |
| editorial_status | enum | Yes | `DRAFT`, `READY_FOR_GATE`, `REVISION_REQUIRED`, `APPROVED_FOR_PUBLICATION`, or `HOLD`. It is not job or WP status. |
| current_version_id | id | No | Latest intended version; present after first version exists. |
| created_at / updated_at | timestamp | Yes | Article lifecycle times. |
| article_version_id / article_id | id | Yes | Stable version identity and owning article. |
| version_number | integer | Yes | Monotonically increases per article. |
| title / slug / body | string | Yes / No / Yes | Snapshot content. Slug may be deferred until publication readiness. |
| language / category | string | Yes / No | Content attributes, initially English. |
| research_refs | list[id] | Yes | Research records relied upon by this version. |
| content_fingerprint | string | Yes | Deterministic comparison value for duplicate/version integrity; algorithm is open. |
| change_summary / material_change | string / boolean | Yes | Why version differs and whether gate re-evaluation is required. |
| created_at | timestamp | Yes | Version creation instant. |

### ENTITY-005 — Quality Gate Result

| Field | Type | Req. | Meaning / validation |
|---|---|---:|---|
| gate_result_id / article_version_id | id | Yes | Stable result and exact evaluated version reference. |
| gate_run_at / check_set_version | timestamp / string | Yes | When and which logical check set ran. |
| checks | list[object] | Yes | Named mandatory check, outcome, finding, evidence refs, and repair guidance. |
| decision | enum | Yes | Exactly `PASS`, `RETRY`, or `HOLD`. |
| aggregate_score | number | No | Informational only if later approved; never overrides failed mandatory check. |
| finding_summary | string | Yes | Safe decision reason. |
| prior_gate_result_id | id | No | Linked recheck history. |

### ENTITY-006 — Pipeline Job

| Field | Type | Req. | Meaning / validation |
|---|---|---:|---|
| job_id / job_type | id / enum | Yes | Stable job and `DISCOVERY`, `RANKING`, `RESEARCH`, `GENERATION`, `QUALITY_GATE`, `REPAIR`, `PUBLICATION`, `RECONCILIATION`, or `REPORTING`. |
| subject_refs | object | Yes | Relevant candidate/article/version/publication references; no dangling target. |
| job_status | enum | Yes | `PENDING`, `CLAIMED`, `RUNNING`, `DEFERRED`, `SUCCEEDED`, `FAILED`, or `HOLD`. Completion means job execution only. |
| stage / priority | string / object | Yes / No | Current logical stage and relative priority context. |
| attempt_count / max_attempts | integer | Yes / Yes | `max_attempts` must be 4 for governed retry work. |
| checkpoint_refs | object | No | References to valid saved outputs, not gratuitous copies. |
| dedupe_key / idempotency_key | string | Yes / No | Internal logical duplicate key; external-effect operation key when needed. |
| lease_or_claim | object | No | Ownership/expiry data if concurrent processing is introduced. |
| last_error / next_eligible_at | object / timestamp | No | Safe classification/context and deferral timing. |
| created_at / updated_at / completed_at | timestamp | Yes / Yes / No | Lifecycle timestamps. |

### ENTITY-007 — Publication Record

| Field | Type | Req. | Meaning / validation |
|---|---|---:|---|
| publication_id / article_version_id / job_id | id | Yes | Operation, exact version, and responsible job. |
| target_site_ref | string | Yes | Config/reference identifier, not credentials. |
| operation_key | string | Yes | Internal idempotency/correlation identity. |
| request_status | enum | Yes | `NOT_STARTED`, `IN_FLIGHT`, `RESPONSE_RECORDED`, `FAILED`, or `UNKNOWN`. |
| wordpress_post_id | string | No | External ID only after observed. |
| wordpress_status | enum | Yes | `UNKNOWN`, `NOT_FOUND`, `DRAFT`, `SCHEDULED`, `PUBLISHED`, `OTHER`, or `ERROR`; represents observed external state. |
| reconciliation_status | enum | Yes | `NOT_REQUIRED`, `PENDING`, `RESOLVED`, or `UNRESOLVED`. |
| request_at / response_at / confirmed_at | timestamp | No | Actual known times; no fabricated confirmation. |
| response_summary / error | object | No | Sanitized protocol outcome/error context. |

### ENTITY-008 through ENTITY-010 — Event, Cost, and Measurement

| Entity / fields | Type | Required meaning |
|---|---|---|
| Execution Event: event_id, occurred_at, severity, event_type, stage, outcome, related_refs, attempt, safe_details | id/time/enums/object | Material event tied to one or more existing records; `safe_details` excludes credentials. |
| Usage Cost: usage_cost_id, job_id, provider_ref, operation_type, usage_amount, cost_amount, currency, value_kind, observed_at, source | id/object/string/number/time | `value_kind` is `ACTUAL`, `ESTIMATED`, or `UNAVAILABLE`; numeric fields are present only when known. |
| Analytics Revenue: measurement_id, scope, scope_ref, period, source_ref, retrieved_at, metrics, currency, completeness | id/enum/string/object/time | Scope is `ARTICLE`, `CATEGORY`, `SITE`, or `OTHER`; metrics stay at the supplied aggregation; revenue is actual only when source supplies it. |

## 7. Inter-Process Data Contracts

| ID | Stage | Minimum input → output | State / recovery obligation | Trace |
|---|---|---|---|---|
| CONTRACT-001 | Discovery | source context → Topic Candidate | persist discovery identity before ranking | FR-001; RULE-001 |
| CONTRACT-002 | Ranking | candidate + available signals → ranking context and ordered eligible set | save inputs/provenance and leave feasibility separate | FR-003–004; RULE-003–004 |
| CONTRACT-003 | Research | selected candidate + planned claims → Research Record(s) | persist source/evidence/gaps; output may be insufficient/conflicting | FR-005; RULE-007–010 |
| CONTRACT-004 | Generation | candidate + sufficient relevant research → Article + Article Version | save immutable-or-equivalent version and research refs before gate | FR-006–007; RULE-016–018 |
| CONTRACT-005 | Quality gate | exact version + research refs → Quality Gate Result | `PASS`/`RETRY`/`HOLD`, findings, check set, and version link persist | FR-008–010; RULE-019–024 |
| CONTRACT-006 | Repair/retry | `RETRY` result + version + attempt context → replacement version or `HOLD` | retain prior result/attempt; never exceed 4 total attempts | FR-010; RULE-029–032 |
| CONTRACT-007 | Publication queue | current passed version → Publication Record + publication job | save operation identity and scheduling state before request | FR-011; RULE-033–034 |
| CONTRACT-008 | WordPress publication | claimed publication job + record → recorded external response/unknown state | do not call HTTP success confirmation; retain external ID if observed | FR-012; RULE-034–035 |
| CONTRACT-009 | Reconciliation | uncertain/recorded operation + external query evidence → reconciled record | resolve, fail safely, or mark unresolved; no blind resend | FR-013; RULE-036 |
| CONTRACT-010 | Reporting | measured records + source metadata → truthful aggregate observation | preserve source, scope, period, completeness, and actual/estimate distinction | FR-016; RULE-040 |

## 8. Status Models and Transitions

| ID | Model | Permitted path / prohibited meaning |
|---|---|---|
| STATUS-001 | Candidate | `DISCOVERED → EVALUATED → SELECTED`; `EVALUATED → SKIPPED` or `HOLD`; `SELECTED → HOLD` when research/eligibility fails. A ranking change does not equal `SELECTED`, and `HOLD` cannot auto-return without recorded review/reopen. |
| STATUS-002 | Article editorial | `DRAFT → READY_FOR_GATE → APPROVED_FOR_PUBLICATION` only after current gate `PASS`; `READY_FOR_GATE → REVISION_REQUIRED` after retryable findings; any appropriate state → `HOLD`. A modified approved version must return to `READY_FOR_GATE`. |
| STATUS-003 | Gate decision | A gate run has final `PASS`, `RETRY`, or `HOLD`; it applies only to its referenced version. `RETRY` leads to repair subject to attempts; `HOLD` blocks automatic advance. |
| STATUS-004 | Job | `PENDING → CLAIMED → RUNNING → SUCCEEDED`; `RUNNING → DEFERRED` for safe stop; `RUNNING → FAILED` for classified failure; retryable work may return to `PENDING` with incremented attempt; unresolved work → `HOLD`. `SUCCEEDED` does not imply publication/business success. |
| STATUS-005 | Publication | `NOT_STARTED → IN_FLIGHT → RESPONSE_RECORDED` or `UNKNOWN`/`FAILED`; observed WP status is separate. Only reconciled evidence can set `wordpress_status=PUBLISHED` with `reconciliation_status=RESOLVED`. |
| STATUS-006 | Reconciliation | `NOT_REQUIRED → PENDING → RESOLVED` or `UNRESOLVED`. `UNRESOLVED` blocks blind resend and requires retained evidence/operator action. |

## 9. Identity, Deduplication, and Idempotency

| ID | Rule |
|---|---|
| INV-001 | Every entity ID is stable and unique; every reference resolves to an existing authorized entity. |
| INV-002 | A candidate dedupe key identifies a comparable topic/context, while article identity is not derived from title alone. |
| INV-003 | A new Article Version has a distinct ID and belongs to exactly one Article; every gate result names exactly one version. |
| INV-004 | A Publication Record names exactly one article version and has a unique operation key per logical publication intent. |
| INV-005 | Internal idempotency/dedupe keys reduce repeated work but do not claim that WordPress provides external idempotency. Unknown effects require reconciliation. |
| INV-006 | A job dedupe key and subject references prevent unexplained duplicate active work; any intentional repeat requires a recorded reason/new logical operation. |

## 10. Integrity Constraints and Invariants

| ID | Constraint | Trace |
|---|---|---|
| INV-007 | No record may use a non-existent referenced candidate, article, version, job, or publication. | FR-014; RULE-037 |
| INV-008 | `APPROVED_FOR_PUBLICATION` requires a current `PASS` result for the exact version; material version change invalidates it. | FR-007–011; RULE-017, 033 |
| INV-009 | A failed mandatory check cannot be neutralized by `aggregate_score`. | FR-009; RULE-024 |
| INV-010 | Retry-governed job attempt_count never exceeds max_attempts=4; resulting unremedied work becomes `HOLD`. | FR-010; RULE-029 |
| INV-011 | Job restart retains last safe checkpoint, attempts, and error history; a stop cannot silently erase a pending subject. | FR-014; RULE-031, 038 |
| INV-012 | A confirmed final publication requires sufficient external evidence, not only a successful request. | FR-012–013; RULE-035–036 |
| INV-013 | Metrics preserve source, period, scope/aggregation and completeness; costs preserve actual versus estimated value kind. | FR-016; RULE-040 |
| INV-014 | Secrets and unnecessary personal data are prohibited in ordinary content, event, research, and metric records. | NFR-006; RULE-044 |

## 11. Versioning and Schema Evolution

Article version number, `check_set_version`, creation/update timestamps, and references to preceding results permit a later reviewer to determine what was evaluated. A schema revision must be versioned and tested against in-flight records before adoption. Records that cannot be migrated safely are explicitly marked for hold/review rather than coerced. The physical migration tool, retention periods, fingerprint algorithm, and data-storage technology are `OPEN_DECISION`.

## 12. Privacy and Security

Credential values never belong in these records. When an operation needs a credential, it may store only a non-secret configuration/reference identifier. Research retention is limited to traceability/evidence needs; full source copies are not assumed appropriate. Error/event details must be sanitized. Data-minimization and least-privilege access apply to source, provider, WordPress, analytics, and monetization access.

## 13. JSON Examples

### Topic Candidate

```json
{
  "candidate_id": "cand_01",
  "topic": "How to choose a home air-quality monitor",
  "category": "Home",
  "language": "en",
  "target_market": "US",
  "discovery": {"origin": "approved_discovery_source", "context": "reader question", "discovered_at": "2026-10-13T08:00:00Z"},
  "opportunity_inputs": {"search_intent": "observed", "competition": "not_yet_assessed"},
  "ranking": {"rank_position": 1, "evaluated_at": "2026-10-13T08:05:00Z"},
  "dedupe_key": "home-air-quality-monitor-selection",
  "candidate_status": "SELECTED",
  "decision_reason": "highest currently eligible relative priority"
}
```

### Research Record

```json
{
  "research_id": "research_01",
  "candidate_id": "cand_01",
  "source": {"url": "https://example.org/source", "title": "Example source", "accessed_at": "2026-10-13T08:10:00Z"},
  "evidence_items": [{"claim_ref": "claim_01", "support": "Explains the stated measurement limitation.", "evidence_kind": "summary"}],
  "verification_status": "SUFFICIENT",
  "conflicts": [],
  "reviewed_at": "2026-10-13T08:12:00Z"
}
```

### Article and Version

```json
{
  "article_id": "article_01",
  "candidate_id": "cand_01",
  "editorial_status": "READY_FOR_GATE",
  "current_version_id": "av_01_v1",
  "created_at": "2026-10-13T08:20:00Z",
  "updated_at": "2026-10-13T08:20:00Z",
  "version": {
    "article_version_id": "av_01_v1",
    "article_id": "article_01",
    "version_number": 1,
    "title": "How to Choose a Home Air-Quality Monitor",
    "body": "Draft content retained separately in a physical implementation.",
    "language": "en",
    "research_refs": ["research_01"],
    "content_fingerprint": "fingerprint-value",
    "change_summary": "initial draft",
    "material_change": true,
    "created_at": "2026-10-13T08:20:00Z"
  }
}
```

### Quality Gate Result

```json
{
  "gate_result_id": "gate_01",
  "article_version_id": "av_01_v1",
  "gate_run_at": "2026-10-13T08:25:00Z",
  "check_set_version": "v1",
  "checks": [
    {"name": "source_traceability", "outcome": "PASS", "mandatory": true, "evidence_refs": ["research_01"]},
    {"name": "headline_alignment", "outcome": "PASS", "mandatory": true, "evidence_refs": []}
  ],
  "decision": "PASS",
  "finding_summary": "All applicable mandatory checks passed."
}
```

### Pipeline Job

```json
{
  "job_id": "job_01",
  "job_type": "PUBLICATION",
  "subject_refs": {"article_version_id": "av_01_v1", "publication_id": "pub_01"},
  "job_status": "PENDING",
  "stage": "scheduled_publication",
  "attempt_count": 0,
  "max_attempts": 4,
  "dedupe_key": "publish:av_01_v1",
  "idempotency_key": "operation:pub_01",
  "created_at": "2026-10-13T08:30:00Z",
  "updated_at": "2026-10-13T08:30:00Z"
}
```

### Publication Record

```json
{
  "publication_id": "pub_01",
  "article_version_id": "av_01_v1",
  "job_id": "job_01",
  "target_site_ref": "wordpress_test_site",
  "operation_key": "operation:pub_01",
  "request_status": "NOT_STARTED",
  "wordpress_status": "UNKNOWN",
  "reconciliation_status": "NOT_REQUIRED"
}
```

## 14. Traceability to PRD and Rules

| Schema area | Supports |
|---|---|
| ENTITY-001 / CONTRACT-001–002 | FR-001–004; RULE-001–006 |
| ENTITY-002 / CONTRACT-003 | FR-005; QCR-001–002; RULE-007–010 |
| ENTITY-003–005 / CONTRACT-004–006 | FR-006–010; RULE-011–032 |
| ENTITY-006 / ENTITY-008 / INV-010–011 | FR-010, FR-014–015; NFR-001–005; RULE-029–045 |
| ENTITY-007 / CONTRACT-007–009 / INV-004–005, 012 | FR-011–013; AC-005–006; RULE-033–036 |
| ENTITY-009–010 / CONTRACT-010 / INV-013 | FR-016; RULE-040–042 |
| INV-014 | NFR-006; RULE-044 |

## 15. Open Decisions and Assumptions

| ID | Item |
|---|---|
| OPEN-S-001 | Physical database/storage, indexing, transaction, locking/lease, and scheduler mechanisms. |
| OPEN-S-002 | Exact candidate and content fingerprint/dedupe algorithms. |
| OPEN-S-003 | WordPress API/authentication fields and query capability needed to map `wordpress_status` and reconcile `UNKNOWN`. |
| OPEN-S-004 | Approved source catalog, risk taxonomy, check-set evolution/review ownership, and retention periods. |
| OPEN-S-005 | Exact analytics, Search Console, and monetization metric availability and attribution grain. |

**Assumption:** a future storage implementation can enforce the declared logical references and unique operation identities. If it cannot, the technology choice does not meet V1 invariants.

### Internal consistency check

Candidate ranking, feasibility, job state, quality decision, request state, observed WordPress state, and reconciliation state are separate. Every gate result points to an article version; current publication eligibility requires its `PASS`; retry is bounded at four total attempts; a request cannot establish external success alone; and no physical database or secret mechanism has been asserted as chosen.
