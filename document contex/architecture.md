# Architecture Blueprint — Mesin Artikel Otomatis V1

## 1. Document Purpose and Status

**Status:** Architecture baseline for review; it is not implementation authorization.  
This document maps product requirements, operational rules, and logical data contracts to a minimum viable system shape. The repository inspection found no application code or existing stack to extend. Therefore all technology selections are **PROPOSED** or **OPEN_DECISION**, never falsely recorded as approved.

## 2. Source of Truth and Dependencies

Priority: approved business decisions → `prd.md` → `rules.md` → `schema.md` → verified repository facts → this architectural recommendation. This document depends on the logical entities (`ENTITY-001` through `ENTITY-010`), contracts (`CONTRACT-001` through `CONTRACT-010`), and invariants (`INV-001` through `INV-014`) in `schema.md`.

## 3. Business and Operational Constraints

- **DECIDED:** display advertising only; AdSense is a target, not a promised approval/revenue source; English, US priority, one multi-category site, SEO-first, and self-hosted WordPress.
- **DECIDED:** prove pipeline and traffic before economic conclusions; cost should stay close to Rp0 during validation.
- **DECIDED:** the local laptop is available only for several hours daily. It is suitable for development/MVP execution but cannot be assumed online.
- **DECIDED:** public WordPress availability for traffic testing must not depend on a switched-off laptop or a local tunnel.
- **VERIFIED:** no code, technology configuration, or repository-approved runtime exists beyond the requested documents. Mentions of Node.js, JavaScript, Docker, n8n, 9router, and an AI model are environmental context only, not selections.

## 4. Architecture Principles

| ID | Principle | Consequence |
|---|---|---|
| AP-001 | Minimum viable architecture first. | Do not introduce microservices, distributed queues, Kubernetes, or always-on infrastructure without demonstrated need. |
| AP-002 | Durable state before automation speed. | Important jobs, checkpoints, gate outcomes, and publication evidence persist outside process memory. |
| AP-003 | Logical separation, proportionate deployment. | Components can share one local application/process while keeping responsibility and contracts distinct. |
| AP-004 | External effects are uncertain. | Model, source, WordPress, analytics, and monetization boundaries validate inputs/outputs and retain uncertainty for reconciliation. |
| AP-005 | Integrity beats throughput. | Ranking cannot bypass gate; retries are bounded; duplicate risk blocks unsafe repeat operations. |
| AP-006 | Safe stop and resumption. | Quota/resource stops defer persisted work; local downtime does not discard it. |
| AP-007 | Security/data minimization by default. | Secrets are separate, external content is untrusted, and logs are sanitized. |

## 5. System Context and External Dependencies

```mermaid
flowchart LR
  OP[Operator] --> APP[Proposed modular V1 engine]
  APP --> STORE[(Persistent state store\ntechnology OPEN)]
  APP <--> AI[AI provider\nconfigured/available only]
  APP <--> SRC[Research/discovery sources\npermitted sources only]
  APP <--> WP[Self-hosted WordPress\ntest or public]
  APP <--> SEARCH[Search Console / analytics\nwhen authorized]
  APP <--> ADS[Ad revenue reports\nwhen available]
  READERS[Readers / search engines] --> WP
```

| Boundary | Required V1 role | Trust/failure treatment |
|---|---|---|
| Operator | configures limits, initiates/resumes work, acts on holds/unknowns | human decision is recorded; no routine alert noise required |
| AI provider | produces research assistance/draft/repair output if configured | output is untrusted; limits, timeout, bad output, and cost/usage can occur |
| Discovery/research sources | provide leads and evidence | source content is untrusted, may be stale/unavailable, and does not automatically support a claim |
| WordPress | accepts content and exposes externally observed article state | request success is not confirmation; timeout may have effect; reconciliation required |
| Search/analytics/ads | provide measurements when access exists | observations may be delayed or aggregate; never invented/over-attributed |

## 6. Component Catalog and Responsibilities

The recommended MVP is a **modular monolith** with an independently durable state store and explicit external adapters. This is **PROPOSED**, not a decision to use any particular language/framework or to run separate services.

| ID | Component | Responsibility / inputs → outputs | Entities | Failure behavior | MVP |
|---|---|---|---|---|---|
| COMP-001 | Candidate Intake | Discovery contexts → validated, deduplicated Topic Candidates | ENTITY-001, 008 | records source/validation failure; no invented candidate data | Required |
| COMP-002 | Opportunity Ranking | candidates + available signals → relative order/selection context | ENTITY-001, 006 | missing signals retained as missing; rank never marks publishable | Required |
| COMP-003 | Research & Evidence | selected candidate/claims → Research Records and evidence gaps | ENTITY-002, 006, 008 | classifies insufficiency/conflict for repair/hold | Required |
| COMP-004 | Article Workspace | evidence + topic → stable Article and Article Version | ENTITY-003, 004, 006 | bad model/draft output remains a failed/retryable job, not a release | Required |
| COMP-005 | Quality & Repair | exact version + evidence → gate decision, repair directive/new version | ENTITY-004, 005, 006 | mandatory failure returns `RETRY` or `HOLD`; cannot queue fail | Required |
| COMP-006 | Job Coordinator | claims, stages, schedules, attempts, checkpoints, safe stop/resume | ENTITY-006, 008 | defers/holds and preserves state; protects against repeat active work | Required |
| COMP-007 | Publication Adapter | passed version + Publication Record → sanitized WordPress request/observation | ENTITY-007, 006, 008 | marks request outcome/unknown, not false confirmation | Required |
| COMP-008 | Reconciliation | uncertain publication + external evidence → resolved/unresolved state | ENTITY-007, 006, 008 | blocks blind resend; holds unresolved conflict | Required |
| COMP-009 | Audit & Usage | component events and known usage → safe events/cost records | ENTITY-008, 009 | logging failure is surfaced and does not expose secret | Required for core events; usage conditional |
| COMP-010 | Business Measurement | authorized source readings → Analytics Revenue Records/report views | ENTITY-010, 008 | records unavailable/incomplete source data truthfully | Required as contract; live integrations conditional |

`COMP-001` through `COMP-006` may run in one process in MVP because they share internal state and have no external trust boundary between them. `COMP-007`, `COMP-008`, and provider/source access stay adapter boundaries because they cause/observe external effects. `COMP-009` is cross-cutting; it must not alter business decisions merely to log them.

## 7. End-to-End Data and Control Flow

```mermaid
flowchart TD
  A[Discover candidate] --> B[Validate / deduplicate]
  B --> C[Rank opportunity]
  C --> D[Select eligible candidate]
  D --> E[Research & verify evidence]
  E --> F[Create versioned draft]
  F --> G{Mandatory quality gate}
  G -->|PASS| H[Persist / queue schedule]
  G -->|RETRY within limit| I[Repair to new version]
  I --> G
  G -->|HOLD or limit reached| J[Persist HOLD / operator decision]
  H --> K[Send WordPress operation]
  K --> L{External state confirmed?}
  L -->|yes| M[Persist confirmed publication]
  L -->|no / uncertain| N[Reconcile external state]
  N --> M
  N --> J
  M --> O[Collect available operational / business observations]
```

| Stage | Component | Contract / required state | Continue only when | Recovery point |
|---|---|---|---|---|
| discovery/dedupe | COMP-001 | CONTRACT-001; ENTITY-001 | identity/context persisted, duplicate decision recorded | candidate saved |
| ranking/selection | COMP-002 + COMP-006 | CONTRACT-002; candidate status | candidate is eligible by status; rank only prioritizes | ranking context saved |
| research | COMP-003 | CONTRACT-003; ENTITY-002 | evidence sufficient for intended claims/risk | research findings saved |
| generation | COMP-004 | CONTRACT-004; ENTITY-003/004 | version and research references saved | version saved |
| gate/repair | COMP-005 | CONTRACT-005/006; ENTITY-005 | all mandatory checks pass for exact current version | gate outcome saved |
| scheduling | COMP-006 | CONTRACT-007; ENTITY-006/007 | passed current version and safe operation identity | queue/operation saved |
| publish/reconcile | COMP-007/008 | CONTRACT-008/009; ENTITY-007 | external expected state evidenced | request/observation saved |
| measurement | COMP-009/010 | CONTRACT-010; ENTITY-008–010 | access/data actually available | retrieved record saved |

This flow implements `FR-001`–`FR-016` and `RULE-001`–`RULE-045`. There is deliberately no edge from generation directly to publication.

## 8. Queue, Checkpoint, and Recovery Architecture

### Conceptual model

`COMP-006` manages logical `Pipeline Job` records (`ENTITY-006`), not an ephemeral in-memory to-do list. A runnable job is selected by persisted status, eligibility, scheduling, priority, and safe-stop state. It records ownership/claim information only if concurrent workers are later enabled; locking/lease technology is `OPEN_DECISION`.

| Concern | V1 behavior | Supporting contract/invariant |
|---|---|---|
| Checkpoints | Persist references to a validated candidate, research result, article version, gate result, publication record, and reconciliation observation at the end of each valuable stage. | CONTRACT-001–009; INV-011 |
| Retry | Job attempt information and prior result remain attached; only defined recoverable failures return to runnable state. Ceiling is four total attempts. | RULE-029–032; INV-010 |
| Safe stop | On configured quota/resource/availability stop, do not start new external work; transition eligible work to `DEFERRED`/pending state with reason and retain queue. | RULE-041–042; NFR-004 |
| Interruption | Restart queries durable jobs; it validates checkpoint currency and resumes the next safe transition. | FR-014; RULE-031 |
| Stale work | A stale source, changed article version, expired claim/lease, or unknown publication state must revalidate/reconcile before continuation. | INV-008, INV-011–012 |
| Duplicate work | Job dedupe key, subject refs, and safe ownership prevent unexplained parallel advancement. | INV-006; RULE-037–039 |

**PROPOSED selection:** one durable queue abstraction backed by the same persistent store used for job state is the minimum shape until repository/runtime evidence justifies an external scheduler/broker. This is a recommendation, not a selected product.

## 9. WordPress Integration and Reconciliation

`COMP-007` accepts only a current `PASS` version and a pre-persisted `Publication Record`. It records the operation key and request timing before/with request dispatch as its physical transaction model allows. Credentials are obtained through a secret/configuration boundary, never stored on the record.

| Situation | Required architecture behavior |
|---|---|
| Request accepted and post can be independently observed in expected state | Save observed external ID/status and set reconciliation `RESOLVED`; only then call publication confirmed. |
| WordPress rejects request | Save sanitized rejection, classify retryability, defer/retry only within rules or hold. |
| Timeout/lost response after possible send | Set request outcome to `UNKNOWN` and reconciliation `PENDING`; query/reconcile before any new send. |
| Existing matching post found | Attach observed external ID/evidence; resolve to correct status or hold conflict—never create another post by default. |
| Internal failure but external post found | Reconcile against external evidence and retain discrepancy event. |
| Article version changed after gate | Publication record/job becomes ineligible; current version must pass a new gate. |
| API cannot supply sufficient confirmation | `UNRESOLVED` is retained and automation stops; the design does not claim exactly-once delivery. |

## 10. Deployment Topology and Environments

```mermaid
flowchart TB
  subgraph A[Stage A — local development / controlled test]
    ENG[Engine components]
    DB[(Persistent state)]
    TESTWP[WordPress test environment]
    ENG <--> DB
    ENG <--> TESTWP
  end
  subgraph B[Stage B — public traffic test]
    PUBWP[Independently hosted public WordPress]
    PUBSTORE[(State store for engine when it runs)]
    ENGINE2[Engine: local initially, later only if justified]
    ENGINE2 <--> PUBSTORE
    ENGINE2 <--> PUBWP
  end
  ENGINE2 -. not required to remain online .-> PUBWP
```

| Stage | Goal / active elements | Boundary / evidence to advance |
|---|---|---|
| A: local | Validate contracts, persistence, quality gate, recovery, controlled WordPress integration. | Demonstrate AC-001–AC-006 in a safe environment; no claim of public traffic. |
| B: public site | Make WordPress site independently reachable; run engine only during available operating windows; gather permitted search/analytics evidence. | Hosting/domain/measurement readiness must be verified; laptop/tunnel cannot be the public availability foundation. |
| C: evidence-based expansion | Consider persistent engine runtime or more capacity only if limited laptop availability/frequency creates a demonstrated business constraint. | Measured benefits must exceed added operating cost/risk. |

No hosting provider, domain status, VPS, tunnel, Docker deployment, or external queue is selected. `ngrok`-style tunneling, if available, is development/test only and not a production availability assertion.

## 11. Security and Trust Boundaries

| Boundary/control | Requirement |
|---|---|
| Secrets | Separate WordPress/provider/analytics secrets from code, content, records, and logs; use a configuration/secret reference, least privilege, and environment separation. Mechanism is open. |
| Inbound external content | Treat source pages and model/provider output as untrusted data; prevent instructions embedded in content from overriding system rules. |
| Publication authority | Only `COMP-007` may cause WordPress publication, and only after `COMP-005` establishes a current `PASS`. |
| Data validation | Validate entity/status/identity at every component boundary; reject malformed or contradictory input with safe diagnostics. |
| Logs | `COMP-009` redacts/omits credentials and unnecessary sensitive data; links safe identities to events. |
| Recovery/backup | Important state requires a backup/recovery plan before relying on it operationally. Backup destination, frequency, and restoration test are `OPEN_DECISION`. |

## 12. Observability and Business Measurement

The minimum observability plane is structured events (`ENTITY-008`) plus queryable state, not a bespoke dashboard. It must show job/candidate/version/publication identifiers, stage, attempt, outcome, hold cause, unknown external outcome, quota stop, and recovery action. `COMP-009` adds known provider usage/cost with actual-versus-estimated labels. `COMP-010` records permitted Search Console/analytics/revenue readings with true site/category/article scope and period.

| Observation | Decision it supports |
|---|---|
| Pipeline stage, attempts, holds, and recovery | fix reliability/capacity before scaling |
| Gate/source/value failures | improve topic research and editorial process |
| Publication reconciliation result | prevent duplicates and resolve integrity risk |
| Known cost/usage and quota stops | adjust cadence/provider strategy within terms |
| Indexing/impressions/clicks/CTR where available | evaluate traffic proof and category choices |
| Actual ad revenue when available | evaluate economics only after monetization data exists |

## 13. MVP Architecture versus Future Expansion

| Required for MVP | Deferred until evidence supports it |
|---|---|
| Logical components COMP-001–008, durable job/checkpoint semantics, current-version quality gate, safe WordPress adapter/reconciliation, core events, secret separation, and basic measurement contracts. | Multi-site orchestration, parallel/distributed workers, external message broker, 24/7 engine runtime/VPS, complex experimentation, revenue optimization, multi-provider abstraction, custom dashboards, and service decomposition. |

Deferral never applies to data integrity, recovery, gate enforcement, credentials, or duplicate-publication protection.

## 14. Architecture Decision Records

| ID | Status | Context/options | Decision or recommendation / trade-off | Trace |
|---|---|---|---|---|
| ADR-001 | PROPOSED | Need a V1 runtime shape; options include modular monolith or distributed services. | Start as modular monolith with logical modules and durable state. Lower operational cost/complexity; may be reconsidered when measured throughput/reliability needs exceed it. | AP-001–003; FR-014 |
| ADR-002 | DECIDED | Pipeline must recover from laptop/process interruption. | Persist jobs/checkpoints outside process memory. Physical store remains open. | NFR-001–004; INV-011 |
| ADR-003 | DECIDED | WordPress responses can be incomplete/uncertain. | Separate request, observed external, and reconciliation states; reconcile before resend. No exactly-once claim. | FR-012–013; INV-012 |
| ADR-004 | DECIDED | Quality vs publishing pressure. | Gate current version before queue; rank/score cannot bypass mandatory failure. | FR-003, FR-008–010; INV-008–009 |
| ADR-005 | PROPOSED | Limited laptop availability and near-zero validation cost. | Run engine locally on demand initially; host public WordPress independently for traffic stage. Engine VPS is not a prerequisite. | NFR-007–008 |
| ADR-006 | OPEN_DECISION | Need physical persistence/queue/scheduler/locking technology. | Evaluate repository/runtime fit, durability, local operation, backup, and safe claim/recovery support before selection. | OPEN-S-001 |
| ADR-007 | OPEN_DECISION | Need WordPress publication/auth/reconciliation interface. | Select only after test-environment capabilities and least-privilege access are verified. | OPEN-S-003; OPEN-R-004 |

## 15. Requirement and Data Traceability

| Requirement/rule | Architecture support |
|---|---|
| FR-001–004; RULE-001–006 | COMP-001/002/006; ENTITY-001; CONTRACT-001/002 |
| FR-005; RULE-007–010 | COMP-003; ENTITY-002; CONTRACT-003 |
| FR-006–007; RULE-011–018 | COMP-004; ENTITY-003/004; CONTRACT-004; INV-003/008 |
| FR-008–010; RULE-019–032 | COMP-005/006; ENTITY-005/006; CONTRACT-005/006; INV-009/010 |
| QCR-005–006; RULE-046–048 | COMP-003/005/009; evidence/risk checks, policy-status event trail, and no-invalid-traffic business boundary |
| FR-011–013; RULE-033–036 | COMP-007/008; ENTITY-007; CONTRACT-007–009; INV-004/005/012 |
| FR-014–015; RULE-031, 037–045 | COMP-006/009; ENTITY-006/008; INV-006/007/011/014 |
| FR-016; RULE-040–042 | COMP-009/010; ENTITY-009/010; CONTRACT-010; INV-013 |
| AC-001–AC-008 | Stage A/B verification, flow sections 7–10, and planned test mapping in `design.md` |

## 16. Risks and Failure Scenarios

| ID | Scenario | Architectural response |
|---|---|---|
| ARISK-001 | Process dies between external effect and saved confirmation. | Persist operation identity/request attempt; set unknown/pending reconciliation; query WordPress before resend. |
| ARISK-002 | Source/model is unavailable, rate-limited, malformed, or too costly. | Classify failure, retain job/checkpoint, respect limit, defer/hold safely; avoid account-limit evasion. |
| ARISK-003 | Two runners claim same job. | Require a safe claim/ownership design before concurrency; retain dedupe/subject identity. |
| ARISK-004 | Article changes after passing. | Version linkage invalidates prior approval and blocks queued publication until re-gated. |
| ARISK-005 | Persistent store is unavailable/corrupt. | Do not advance critical state without durable outcome; surface persistence failure and require backup/recovery design. |
| ARISK-006 | Public site depends on laptop/tunnel. | Do not call Stage B ready until independently hosted public availability is verified. |
| ARISK-007 | Analytics/AdSense data absent or aggregate. | Preserve unavailable/aggregate truth and never infer per-article revenue or economic success. |

## 17. Open Decisions and Unverified Assumptions

| ID | Open / unverified item |
|---|---|
| OPEN-A-001 | Runtime language/framework and whether existing environment tooling is usable after actual inspection. |
| OPEN-A-002 | Persistent store, transaction/claim/lock/backup model, queue scheduler, and recovery test design. |
| OPEN-A-003 | WordPress test/public hosting, authentication permissions, publication API, and reconciliation query capabilities. |
| OPEN-A-004 | Permitted discovery/research sources, provider limits/cost telemetry, and approved quota/budget limits. |
| OPEN-A-005 | Analytics/Search Console/ad reporting access and data grain. |
| OPEN-A-006 | Notification mechanism and operator escalation channel. |

**Unverified assumption:** local development can reach a safe WordPress test environment and later authorized external integrations. No live integration, public site, model capacity, policy approval, or revenue result has been verified by this documentation task.

### Internal consistency check

The proposed modular monolith is deliberately a recommendation, not an invented stack. The flow keeps pure ranking separate from mandatory gates; persisted jobs/checkpoints enable limited-laptop recovery; WordPress confirmation remains distinct from request success; measurement remains optional/truthful until data access exists; and every listed component or ADR maps to prior requirement, rule, or schema IDs.
