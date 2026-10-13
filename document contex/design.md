# Implementation Design Blueprint — Mesin Artikel Otomatis V1

## 1. Document Purpose and Status

**Status:** Implementation blueprint for approval; no code/configuration/infrastructure is changed by this document.  
This design makes the approved logical architecture executable at module and contract level while retaining unresolved technology choices. It covers the MVP critical path only: discovery through confirmed/reconciled WordPress publication and truthful operational/business measurement.

## 2. Source of Truth and Dependencies

Priority is: approved user decisions → `prd.md` → `rules.md` → `schema.md` → `architecture.md` → this document. It uses `FR-*`, `NFR-*`, `AC-*`, `RULE-*`, `ENTITY-*`, `CONTRACT-*`, `STATUS-*`, `INV-*`, `COMP-*`, and `ADR-*` exactly as defined in the prior documents. No underlying code exists in the repository; therefore path names, programming language, database, queue, provider SDK, and WordPress interface are not selected.

## 3. Implementation Design Principles

1. **Persist before unsafe advance:** save identities, output references, decision, attempt, and status before relying on restart/retry behavior.
2. **Make one responsibility testable:** modules have explicit inputs, outputs, validation, effects, and failure results, but may live in one deployable application (`ADR-001`).
3. **Use schema terms without substitution:** status and entity names below are from `schema.md`; no universal status field represents multiple realities.
4. **Guard external effects:** source/model output is untrusted; WordPress may have acted when a response is lost; reconcile before repeat.
5. **Gate before queue:** a high rank, draft existence, score, or job success cannot bypass the current-version `PASS` requirement.
6. **Resume, do not replay blindly:** recovery reuses valid checkpoints and invalidates them when their source, version, or external status no longer supports reuse.
7. **Keep the MVP small:** a modular application plus durable state is a recommended starting point. New services/providers/automation layers require evidence, not aesthetic preference.

## 4. Repository Findings and Existing Constraints

**VERIFIED:** the repository contains only five requested Markdown files under `document contex`; there are no source files, package manifests, environment files, tests, or pre-existing implementation conventions to extend. The documents mention Node.js, JavaScript, Docker, n8n, 9router, and an AI model only as user environment context; no capability, license, terms, availability, or suitability was verified.

**Implementation consequence:** do not define final source paths, imports, package names, endpoints, migrations, model names, or credentials. Before coding, perform the Phase 0 baseline in section 17 and update the implementation choice through the relevant open decision rather than retroactively changing these contracts.

## 5. Module Catalog

| ID | Module / mapped component | Public responsibility | Data read/write | Primary validation / failure | Recovery and test focus |
|---|---|---|---|---|---|
| MOD-001 | Candidate Intake / COMP-001 | Normalize discovered lead, establish identity, record context, check duplicate relation. | ENTITY-001, 008 | core topic/origin/time and logical identity; validation error cannot rank | repeat discovery produces link/skip/reason, not unexplained duplicate |
| MOD-002 | Ranking / COMP-002 | Evaluate available opportunity inputs and return relative ordering/selection eligibility. | ENTITY-001, 006, 008 | missing inputs are explicit; no numeric eligibility threshold | deterministic given same inputs/config; rank does not publish |
| MOD-003 | Research Evidence / COMP-003 | Retrieve/record permissible source evidence and gap/conflict findings per planned claim. | ENTITY-002, 006, 008 | traceability, safe source metadata, risk/currency assessment | valid research reused only if still current/relevant; unsupported claim reaches hold path |
| MOD-004 | Article Workspace / COMP-004 | Create Article identity and successive Article Version snapshots. | ENTITY-003, 004, 006, 008 | English/required content, research refs, version/change semantics | generation retry makes new version; prior version/history remains |
| MOD-005 | Quality Repair / COMP-005 | Evaluate current version, produce Gate Result, prepare bounded repair directive/version. | ENTITY-004, 005, 006, 008 | every applicable mandatory check; `PASS` only when all pass | rejects stale gate result; counts attempts and holds after ceiling |
| MOD-006 | Job Coordinator / COMP-006 | Create/claim/run/defer/complete/hold jobs and checkpoints; schedule publication. | ENTITY-006, 008 and subject refs | permitted state transition, attempt bound, current subject refs | restart and duplicate-claim tests |
| MOD-007 | Provider & Source Adapters / COMP-003 boundary | Isolate model/source request mechanics from research/generation logic. | request/response summaries, ENTITY-008/009 | config/auth/timeout/rate/error classification | no automatic account-limit evasion; response retained only after validation |
| MOD-008 | WordPress Publication Adapter / COMP-007 | Dispatch safe publication request and capture observed response. | ENTITY-007, 006, 008 | current gate pass, operation key, config reference | timeout → `UNKNOWN`/pending reconciliation, not resend |
| MOD-009 | Publication Reconciliation / COMP-008 | Query/compare external evidence and resolve or hold discrepancy. | ENTITY-007, 006, 008 | correlation/identity and external evidence quality | never declares exactly-once; blocks unsafe repeat |
| MOD-010 | Audit Usage Reporting / COMP-009–010 | Emit safe events, usage/cost and imported measurement observations. | ENTITY-008–010 | referenced IDs, safe details, truthful scope/value kind | measurement unavailable is a recorded condition, not zero/success |

`MOD-001`–`MOD-006` can be implemented inside one application boundary. `MOD-007` and `MOD-008` are separate adapter modules because credentials and effects cross trust boundaries. `MOD-009` is separate from dispatch because reconciliation must work after a crash. `MOD-010` stays cross-cutting to avoid making business logic dependent on a specific monitoring product.

## 6. Module Responsibilities and Boundaries

| Boundary | Must own | Must not own |
|---|---|---|
| Candidate / ranking | Discovery identity, dedupe decision, relative ordering | Source truth, article quality, publication authority |
| Research / workspace | Claim evidence, source gaps, versioned draft content | Gate final decision, WordPress external state |
| Quality / repair | Mandatory checks and `PASS`/`RETRY`/`HOLD` result for exact version | Ranking priority, external confirmation |
| Job coordinator | Safe internal lifecycle, attempts, checkpoints, scheduling | Treating a job outcome as WordPress/business success |
| Publication adapter | Sending one correlated request and recording available response | Concluding confirmation from transport success alone |
| Reconciliation | External-state evidence and discrepancy resolution | Mutating article content or bypassing gate |
| Audit/reporting | Safe event/metric record and truthfully scoped measurement | Storing credentials, deciding eligibility, inventing unavailable values |

## 7. Function and Interface Contracts

These are logical TypeScript-like signatures, not selected language/API contracts. `Result<T>` means a normal value or classified failure; its physical type is open. Every operation validates its preconditions and emits safe event context through `MOD-010` when material.

| ID | Operation / signature | Preconditions → normal output | Failures, effects, idempotency | References |
|---|---|---|---|---|
| IF-001 | `upsertCandidate(input): Result<Candidate>` | discovery core topic/origin/time available → persisted ENTITY-001 with duplicate relation/decision | validation error; same dedupe key must converge to recorded decision, not uncontrolled new candidate | CONTRACT-001; RULE-001–002 |
| IF-002 | `rankCandidates(candidateIds): Result<RankedCandidate[]>` | candidates exist → ordered ranking context | missing inputs are explicit; read/recompute has no publication effect | CONTRACT-002; RULE-003–004 |
| IF-003 | `recordResearch(candidateId, evidence): Result<ResearchRecord>` | candidate exists; source is permitted/traceable → ENTITY-002 | source/verification/config errors; output is idempotent only on stable source/evidence identity | CONTRACT-003; RULE-007–010 |
| IF-004 | `createArticleVersion(articleId?, candidateId, draft): Result<ArticleVersion>` | candidate/research refs valid → article identity + new/current version snapshot | invalid output/generation failure; identical retry must not overwrite prior evaluated version | CONTRACT-004; RULE-016–018 |
| IF-005 | `runQualityGate(articleVersionId): Result<QualityGateResult>` | version and required refs exist → persisted result with all check findings | evaluation/persistence error; repeat creates an auditable new gate run unless same result is known reusable | CONTRACT-005; RULE-019–024 |
| IF-006 | `startRepair(gateResultId): Result<PipelineJob>` | decision is `RETRY`, repair path defined, attempts remain → repair job/version context | non-recoverable/stale/ceiling → `HOLD`; increments governed attempt lifecycle | CONTRACT-006; RULE-029–032 |
| IF-007 | `createOrUpdateJob(spec): Result<PipelineJob>` | valid subject refs/status transition → persistent job and checkpoint refs | duplicate active job resolves by dedupe/claim rule; no external effect | ENTITY-006; INV-006–011 |
| IF-008 | `claimNextRunnableJob(context): Result<PipelineJob?>` | safe-stop not active; due eligible job exists → one claimed job | storage/concurrency failure; a claim must be exclusive/lease-safe when concurrency exists | STATUS-004; RULE-039–042 |
| IF-009 | `schedulePublication(articleVersionId): Result<PublicationRecord>` | exact version has current `PASS`, article is unchanged → record + publication job | stale/missing pass blocks; repeated call returns existing logical operation or conflict, not another intent | CONTRACT-007; INV-004, 008 |
| IF-010 | `submitToWordPress(publicationId): Result<PublicationRecord>` | record is dispatchable and not unknown/unresolved; config present → request/response observation saved | timeout/auth/publication error; dispatch external effect; operation key correlates but does not promise remote idempotency | CONTRACT-008; RULE-034–036 |
| IF-011 | `reconcilePublication(publicationId): Result<PublicationRecord>` | external query capability/config as needed → resolved external observation or unresolved result | query/identity ambiguity; safe to repeat reconciliation, not blind dispatch | CONTRACT-009; INV-012 |
| IF-012 | `recordEventAndUsage(input): Result<void>` | known subject refs/details sanitized → event/usage record | persistence error must surface; never contains secret | ENTITY-008/009; RULE-043–044 |
| IF-013 | `importBusinessObservations(query): Result<AnalyticsRevenueRecord[]>` | authorized source/period/scope → truthful measured records | unavailable/auth/config data produces safe failure/unavailable event; no fabricated zero or attribution | CONTRACT-010; RULE-040 |

### Cross-module result classification

| Class | Typical handling |
|---|---|
| `VALIDATION_ERROR` | Do not retry until input/state/config is corrected; retain safe detail. |
| `SOURCE_VERIFICATION_ERROR` | Repair/research only if a defined evidence path exists; otherwise gate/candidate `HOLD`. |
| `GENERATION_ERROR` | Retry only for a transient/repairable output and within ceiling. |
| `QUALITY_GATE_ERROR` | Convert to `RETRY` or `HOLD` through `MOD-005`, never queue. |
| `RATE_LIMIT_ERROR` / `TIMEOUT_ERROR` | Defer/retry only when safe; respect provider limits; reconcile if external effect is possible. |
| `AUTHENTICATION_ERROR` / `CONFIGURATION_ERROR` | Block affected integration; notify/action required; never log secret. |
| `PERSISTENCE_ERROR` | Do not advance an unsafe transition as completed; retain/process safe failure as possible. |
| `PUBLICATION_ERROR` / `RECONCILIATION_ERROR` | Classify rejection vs uncertain effect; reconcile before another dispatch where applicable. |

Error naming is a proposed logical vocabulary because the repository provides no existing convention. It must be mapped consistently in the eventual implementation and events.

## 8. End-to-End Execution Design

| # | Owner / input | Persist before/after | Precondition → result | Failure / duplicate protection |
|---:|---|---|---|---|
| 1 | MOD-001 / discovery context | Candidate and event | valid identity → `DISCOVERED` candidate | invalid/missing input stops ranking; dedupe key checked |
| 2 | MOD-001 / candidate | candidate relation/decision | equivalent check → retained/linked/skipped candidate | uncertain similarity is recorded, not silently merged |
| 3 | MOD-002 / candidates/signals | ranking context | data available → relative order | unavailable signal remains missing, not invented |
| 4 | MOD-006 / ranked candidate | selected job/candidate reason | eligible → `SELECTED` | high rank cannot override skip/hold/quota state |
| 5 | MOD-003 / selected candidate/claims | Research Records + job checkpoint | traceable evidence → sufficient research | conflict/gap records `RETRY`/`HOLD` path |
| 6 | MOD-004 / evidence | Article + Version + checkpoint | valid draft input → version snapshot | invalid provider output becomes classified failure |
| 7 | MOD-005 / exact version | Gate Result + event | all required checks → `PASS` | no gate bypass; result binds version |
| 8 | MOD-005/006 / retry result | attempt, repair job, new version | defined repair and attempts <4 → recheck | permanent/no remedy or ceiling → `HOLD` |
| 9 | MOD-006 / current `PASS` version | Publication Record/job | unchanged passed version → schedule | existing operation returned/checked, not duplicate queue entry |
| 10 | MOD-008 / dispatchable record | intent/request outcome | safe operation → request dispatch | pre-save/correlation and external identity reduce retry ambiguity |
| 11 | MOD-009 / response + WP evidence | reconciliation outcome | adequate evidence → resolved confirmed/failure state | unknown state blocks resend |
| 12 | MOD-010 / entity/job outcomes | event/cost/measurements | source data available → truthful record | unavailable aggregate data stays unavailable/aggregate |

### Successful example

`cand_01` is created, deduplicated, ranked, selected, and researched. `av_01_v1` cites valid evidence, receives a gate `PASS`, and creates only `pub_01`. The adapter records the WordPress request; reconciliation observes the corresponding external post in its expected status and marks `pub_01` `RESOLVED`. Events and available cost/measurement records are linked by IDs. The job `SUCCEEDED` signifies the execution completed; the confirmed external result is held separately; revenue is still unproven.

### Failure example ending in `HOLD`

A selected candidate yields a draft whose key claim cannot be supported. Gate returns `RETRY`, creates an explicit repair job and a new version after research repair. After the fourth total governed attempt, the claim remains unsupported. `MOD-005` writes `HOLD` with the specific evidence finding, `editorial_status=HOLD`, related job `HOLD`, and audit events. No publication record is dispatched; the next eligible candidate may be selected.

## 9. State Machines and Transitions

| Model | Trigger / allowed transition | Preconditions / effects | Forbidden handling |
|---|---|---|---|
| Candidate (`STATUS-001`) | `DISCOVERED→EVALUATED→SELECTED`; `EVALUATED→SKIPPED/HOLD`; `SELECTED→HOLD` | save evidence/ranking/decision reason | rank cannot directly create article/publication; held item requires recorded reopen review |
| Article (`STATUS-002`) | `DRAFT→READY_FOR_GATE`; gate pass → `APPROVED_FOR_PUBLICATION`; retry → `REVISION_REQUIRED`; any suitable state → `HOLD` | current version, research refs, gate outcome saved | changed approved version cannot retain prior approval |
| Gate (`STATUS-003`) | one run → `PASS`, `RETRY`, or `HOLD` | exact version and all mandatory outcomes recorded | `PASS` with failed mandatory check is invalid |
| Job (`STATUS-004`) | `PENDING→CLAIMED→RUNNING→SUCCEEDED`; `RUNNING→DEFERRED/FAILED/HOLD`; retry → `PENDING` | transition and checkpoint/error/attempt saved coherently | `SUCCEEDED` cannot mean published/revenue; concurrent second claim is rejected/controlled |
| Publication (`STATUS-005`) | `NOT_STARTED→IN_FLIGHT→RESPONSE_RECORDED`, `FAILED`, or `UNKNOWN` | operation identity and request evidence persisted | `UNKNOWN` cannot be redispatched before reconciliation |
| Reconciliation (`STATUS-006`) | `NOT_REQUIRED→PENDING→RESOLVED/UNRESOLVED` | observed external evidence/reason persists | unresolved cannot be reported confirmed |

## 10. Persistence, Checkpoints, and Idempotency

### Persistence boundary

The eventual storage implementation must atomically or recoverably preserve enough state that post-crash behavior follows `INV-001`–`INV-014`. Exact transaction/locking primitives are `OPEN-A-002`; this design names the required semantics rather than inventing them.

| Event | Minimum durable data before next unsafe step | Reuse/invalidation rule |
|---|---|---|
| Candidate discovered | candidate identity, dedupe key, origin/context/status | reusable unless intentionally re-evaluated or merged |
| Ranking complete | candidate IDs, available signal provenance, relative result/time | re-evaluate when inputs/policy/candidate eligibility materially changes |
| Research complete | source refs, evidence/gaps/conflicts/risk review time | recheck when stale, source changed, claim/article changes, or risk requires it |
| Draft/version created | article/version IDs, content fingerprint, research refs, material-change flag | prior gate result is invalid for material new version |
| Gate complete | exact version, check set, findings/decision/attempt link | reusable only for unchanged version and still-valid dependency/policy context |
| Publication scheduled | current gate pass reference, publication record, operation key, job | invalidate if version changes or gate no longer current |
| Request attempted | dispatch intent, operation key, time, any response | never infer no effect from missing response; reconcile |
| Reconciliation complete | observed external ID/status/evidence/time | re-query when unresolved or later conflict requires it |

### Required crash/concurrency behavior

- Crash before a result persists: job must not be marked successful; rerun validates whether any external effect could have occurred.
- Crash after an external effect but before confirmation: publication is `UNKNOWN`/`PENDING`; reconciliation precedes resend.
- Recovery retry: preserves count and prior gate/failure context; attempt four is the ceiling for governed repair/retry work.
- Two triggers: use subject/dedupe identity and a safe claim/lease/transaction capability selected later; no parallel external dispatch unless ownership is safe.
- Article changes after pass: new material version invalidates pass and queue eligibility (`INV-008`).

Internal keys make internal behavior traceable but do not make a remote WordPress API idempotent. Reconciliation is the required fallback when remote guarantees are absent.

## 11. AI Provider and Research Source Adapters

| Adapter contract | Input / output | Required behavior |
|---|---|---|
| Discovery/source search | approved query/context → candidate/source leads with provenance | preserve origin, distinguish result listing from accessed source content, respect source/provider terms, classify unavailable/rate-limited response |
| Source access/evidence extraction | permitted source reference → bounded evidence candidates, metadata, access time | treat webpage content as untrusted; never equate model/source summary with verified claim until MOD-003 maps and checks it |
| Model generation/repair | validated task context + research refs → draft/repair output plus available usage metadata | validate empty/truncated/invalid/off-topic response; create a new version only after validation; output is not proof |
| Usage observation | adapter/provider response → available usage/cost observation | label actual/estimated/unavailable; no assumed tariffs or cross-account aggregation |

Timeout, rate limit, malformed response, missing configuration, authentication failure, temporary unavailability, and permanent unsupported capability are classified explicitly. No adapter may rotate accounts, evade rate limits, or assume all models support structured outputs/tool calls. A single provider-specific adapter is sufficient for V1 until a concrete second-provider requirement exists.

## 12. Quality Gate and Retry Design

| Check | Inputs / logic | `PASS` | `RETRY` | `HOLD` |
|---|---|---|---|---|
| Source traceability & claim support | version claims, Research Records, evidence links | material claims have appropriate supporting traceable evidence | localized missing/weak support has a defined research/wording repair | material evidence absent, fabricated, or unresolved after allowed attempts |
| Accuracy & consistency | title/body/citations/dates/names/uncertainty | no material conflict | localized correctable conflict | unreconciled material contradiction/integrity concern |
| Value, relevance & originality | reader need, structure, existing-content comparison | clear value and no unintended redundant content | focus/value/duplication can be repaired | inherently redundant/low-value or unsafe derivative content remains |
| Headline & compliance/risk | headline/body, applicable policy/risk evidence | honest aligned title and applicable controls satisfied | corrective wording/structure/verification is defined | prohibited or materially unknown/unsafe issue |
| Technical readiness | current version, gate relation, publication metadata, queue/publication duplicates | dispatchable current `PASS` version | correctable metadata/configuration fault | identity/integrity cannot be safely established |

`MOD-005` executes all applicable checks for the exact `article_version_id`, persists individual findings, then computes only `PASS`, `RETRY`, or `HOLD`. An optional score may later aid review but cannot reverse a failed mandatory check (`RULE-024`). Repair consumes previous findings and creates or identifies a new version. It never automatically confers pass. When attempt limit is reached or a failure is permanent, all affected automatic progression becomes `HOLD`.

## 13. WordPress Publication and Reconciliation

1. Validate that `article_version_id` is current and associated with a still-valid `PASS`.
2. Create or find one `Publication Record` with unique `operation_key`; reject conflicting logical intent.
3. Claim its publication job only after checking no `UNKNOWN`/`PENDING` predecessor exists.
4. Persist dispatch intent/correlation according to selected durable semantics, then issue the configured WordPress request.
5. Persist sanitized response/transport error as `RESPONSE_RECORDED`, `FAILED`, or `UNKNOWN`; do not label it confirmed merely for HTTP transport success.
6. Query WordPress through the available safe reconciliation capability using external ID/correlation/other verified identity evidence.
7. Compare external article identity/status to the record; write `RESOLVED` only when adequate evidence supports it.
8. If remote record conflicts, cannot be found after possible send, or interface cannot prove state, write `UNRESOLVED`/`HOLD`, emit actionable event, and do not blind resend.

| Case | Required result |
|---|---|
| Confirmed successful request/post | `wordpress_post_id` and observed state saved; reconciliation `RESOLVED`; confirmed only then. |
| Explicit WordPress rejection | request `FAILED`; retry only if classified recoverable and no uncertain prior effect. |
| Timeout/lost response | request `UNKNOWN`; reconciliation `PENDING`; no retry dispatch first. |
| Existing post found | correlate/reconcile record or hold conflict; no duplicate creation. |
| Internal says failed; WP post exists | external evidence/event retained; reconciliation corrects known state without erasing history. |
| Version changed after scheduling | existing record is non-dispatchable; gate the new version; do not swap content silently. |

## 14. Configuration and Secret Management

| Category | Required? | Purpose / validation / absent behavior |
|---|---:|---|
| Environment identity | Yes | Identify local/test/public environment; prevent unintended cross-environment publication; invalid/missing blocks affected operation. |
| Persistent-state connection/reference | Yes | Required for recovery; must be reachable/validated before critical job processing. |
| Provider/source configuration | Conditional | Required only for enabled adapter; capability/auth/terms errors block that adapter and retain jobs. |
| WordPress target and secret reference | Yes for publication | Validate target/environment and secret reference before dispatch; missing/invalid blocks publication safely. |
| Timeout/retry configuration | Yes | Must enforce not exceed 4 attempts; no unapproved numeric defaults documented here. |
| Quota/cost stop configuration | Conditional | When approved/configured, drives safe stop; absent means system must not pretend a limit value exists. |
| Schedule/queue configuration | Yes for automated publish | Validate cron/timezone/eligibility semantics after technology selection; invalid keeps job deferred. |
| Logging/notification configuration | Yes for logging; notification conditional | sanitize details; missing notification channel does not remove event history. |
| Analytics/measurement credentials references | Conditional | Required only to import data; missing access creates unavailable observation, not fabricated metric. |

Secret values must live in a mechanism chosen later with least privilege and must not appear in source, article, record, test fixture, or error/event detail. Development, test, and public targets use separate configuration references as needed.

## 15. Error Handling and Observability

| Error class | Retry? | Hold/notify condition | Diagnostic minimum |
|---|---|---|---|
| Validation/config/auth | No until corrected | block dependent work; notify if operator action required | entity/job, stage, safe reason, config reference name—not value |
| Source verification | Only a defined alternate research/repair path | hold material unsupported/unsafe claim | claim/evidence refs, gap/conflict/risk |
| Generation/quality | Only if classified recoverable and attempts remain | hold permanent failure or ceiling | version, gate/finding, attempt, repair directive |
| Rate limit/temporary timeout | Only after provider-safe deferral; external effects require reconcile | notify if blocks pipeline/limit needs action | provider ref, operation, retry eligibility, time |
| Persistence | No unsafe success transition | notify/investigate when durable state cannot be ensured | subject/job/status intended, safe error classification |
| Publication/reconciliation | dispatch retry only after safety check | notify unresolved/possible duplicate or external conflict | publication ID, operation key, request/observed/reconcile states |

Every material event links available candidate, article, article version, job, and publication IDs. Notifications are reserved for blocked/held, integrity-threatening, externally uncertain, or action-required events. Routine stage events remain inspectable without alerting. Metric dashboards are deferred; structured records and simple reports suffice for V1.

## 16. Testing Strategy and Acceptance Mapping

| Level / test | Prerequisite and steps | Expected evidence | Coverage |
|---|---|---|---|
| Unit: ranking/dedupe | fixed candidate inputs, including same-title/non-equivalent and same-topic variants | stable relative order; recorded duplicate decision; no threshold-based publishability | FR-002–004; RULE-002–004 |
| Unit: status/gate/retry | fixture exact versions, failures, attempts 0–4 | only legal transitions; mandatory failed check blocks pass; fifth attempt rejected/held | FR-007–010; AC-002–003; INV-008–010 |
| Unit: identity/idempotency | repeated create/schedule/dispatch-intent requests | one logical publication intent; history preserved | FR-011–014; INV-004–006 |
| Unit: config/secrets | missing/invalid config fixtures | safe block/classification; no secret in output | NFR-006; section 14 |
| Integration: persistence/restart | stop after research, version, gate, and queued-publication checkpoints; reload state | resume from valid checkpoint; no silent loss/full replay | FR-014; AC-004; INV-011 |
| Integration: repair loop | intentional correctable gate failure, then repair | new version, recheck, bounded attempts/history | FR-007–010; RULE-029–032 |
| Integration: WordPress adapter mock | accepted, rejected, timeout-after-send, duplicate-existing responses | request/unknown/reconciliation statuses are separate; no false confirm | FR-012–013; AC-005–006 |
| E2E: controlled success | test WP environment, one verified candidate → gate → schedule → publish → independent check | confirmed external expected state and linked full audit trail | AC-001 |
| E2E: unresolved source | material claim lacks evidence through allowed repair path | `HOLD`, no publication operation dispatch | AC-002–003 |
| E2E: unknown WordPress state | simulate lost response after possible dispatch, then reconcile | no blind duplicate; resolved or explicit unresolved hold | AC-005–006 |
| E2E: quota safe stop | approved test limit reached while work waits | new work deferred; queue/checkpoints remain recoverable | NFR-004; AC-008 |
| Environment: public observation | independently available public site plus authorized measurement source | observed indexing/traffic data recorded at real aggregation; no claim from mocks | AC-007 |
| Environment: economics | authorized measurable cost/revenue data when available | actual vs estimate and scope/period retained for comparison | AC-008 |

Mocks prove contract handling, not live provider/WordPress success. A test WordPress environment proves only that environment. Controlled public checks must not generate invalid traffic, clicks, or production-damaging content.

## 17. Implementation Sequence and Completion Criteria

| Phase | Goal / prerequisite | Components / required proof | Completion criterion / main risk |
|---|---|---|---|
| 0. Verify baseline | approved documents; inspect actual repo/environment | validate source-of-truth IDs, choose technology through open decisions, validate permitted test targets | choices and conflicts documented; no assumed tool capability |
| 1. Establish durable contracts | Phase 0 storage decision | ENTITY/CONTRACT/STATUS validation, persistent records, safe config refs | restart/load and invariant tests pass; risk: unsafe state mapping |
| 2. Orchestration and checkpoint | Phase 1 | MOD-006 plus core event trail | claim/defer/restart/attempt/hold behavior passes; risk: duplicate processing |
| 3. Candidate and research | Phases 1–2, permitted sources | MOD-001–003; traceable evidence records | ranking remains separate from eligibility; risk: unsupported claims |
| 4. Article and gate | Phase 3 | MOD-004–005; version/gate/repair tests | current-version pass and bounded retry pass; risk: gate bypass |
| 5. Publication/reconciliation | Phase 4, safe WordPress test capability | MOD-008–009 and publication state tests | timeout/duplicate/reconcile tests pass; risk: external unknowns |
| 6. Observability/usage | Phases 1–5 | MOD-010 events/cost and basic report/query | decisions/failures are traceable; risk: secret leakage |
| 7. Controlled E2E | Phases 1–6, test environment | AC-001–006 scenarios | controlled success/recovery/hold/unknown tests pass |
| 8. Public traffic readiness | Stage B public hosting + authorization | public WordPress plus truthful measurement import | site availability and AC-007 readiness verified; risk: laptop dependency |
| 9. Economic evaluation | available data, not merely publication | cost/revenue observations and monthly review | AC-008 comparability available; no invented ROI target |

This sequence is a blueprint, not permission to begin implementation, introduce dependencies, or deploy public infrastructure.

## 18. Requirement and Rule Traceability

| Source | Design modules/contracts/tests |
|---|---|
| FR-001–004; RULE-001–006 | MOD-001/002, IF-001/002, Phase 3, unit ranking/dedupe |
| FR-005; QCR-001–002; RULE-007–010 | MOD-003/007, IF-003, gate source check, E2E unresolved source |
| FR-006–007; QCR-003–004; RULE-011–018 | MOD-004, IF-004, version/checkpoint rules, unit version test |
| FR-008–010; RULE-019–032 | MOD-005/006, IF-005–008, section 12, unit/integration repair tests |
| QCR-005–006; RULE-046–048 | MOD-003/005/010, sections 11–12/15, policy/risk evidence and safe business-boundary event tests |
| FR-011–013; RULE-033–036 | MOD-006/008/009, IF-009–011, section 13, WP timeout E2E |
| FR-014–015; NFR-001–005; RULE-037–045 | MOD-006/010, IF-007/008/012, section 10/15, recovery tests |
| FR-016; NFR-004/006/008; RULE-040–042 | MOD-010, IF-013, sections 14–16, measurement/economics test |
| AC-001–AC-008 | section 16 and Phases 7–9 |

## 19. Design Decisions and Trade-offs

| ID | Status | Decision / trade-off |
|---|---|---|
| DD-001 | PROPOSED | Implement logical modules in the modular-monolith shape of ADR-001. It reduces V1 operations but requires clean contracts to avoid a future untestable monolith. |
| DD-002 | DECIDED | Persist versioned gate, job, and publication state rather than relying on process memory. It adds state-management work but is necessary for recovery and integrity. |
| DD-003 | DECIDED | Treat external publication as at-least-uncertain, then reconcile. This may delay final state but avoids an unverifiable exactly-once claim. |
| DD-004 | DECIDED | Use current-version mandatory gate before scheduling. This can reduce volume but protects V1 quality/compliance goals. |
| DD-005 | PROPOSED | Begin with structured event records/report queries rather than a custom dashboard. It meets MVP audit/measurement needs with lower cost. |
| DD-006 | OPEN_DECISION | Select physical persistence, lock/lease, scheduler, secret, provider, and WP interface mechanisms only after Phase 0 capability validation. |

## 20. Open Decisions, Risks, and Unverified Assumptions

| ID | Item / impact |
|---|---|
| OPEN-D-001 | Actual language/runtime/repository conventions; affects module packaging only, not contracts. |
| OPEN-D-002 | Durable-store transactions, lock/lease, backup, queue scheduler, and restore test; affects safe concurrent/recovery implementation. |
| OPEN-D-003 | WordPress test/public target, auth permissions, API/query/reconciliation behavior; blocks live publication verification until confirmed. |
| OPEN-D-004 | Approved sources, risk taxonomy, official policy verification cadence, provider model capability/terms/limits; affects evidence and compliance operation. |
| OPEN-D-005 | Configured budget/quota stop values and notification destination; safe-stop semantics are defined but values/delivery are not. |
| OPEN-D-006 | Search Console/analytics/ad-revenue authorization and data granularity; blocks business measurement claims until available. |
| RISK-D-001 | Physical persistence choice may not support required safe transitions. Mitigate by proving invariants/restart/duplicate tests before external dispatch. |
| RISK-D-002 | Reconciliation capability may be insufficient for WordPress timeout cases. Mitigate by retaining `UNRESOLVED`/hold fallback and not promising exactly once. |
| RISK-D-003 | Provider/source access may be unreliable or costly. Mitigate with bounded retries, safe stop, usage records, and no rate-limit evasion. |
| RISK-D-004 | A public site may be unavailable if it relies on local runtime. Mitigate by verifying independent hosting before Stage B. |

**Unverified assumptions:** a legal/permitted source and provider path can be configured; a WordPress test environment can support controlled publication; future state storage can enforce the logical invariants; and authorized measurement data may become available. None is a verified production capability or a revenue assertion.

### Internal consistency audit

- Each module has a defined owner/boundary and maps to a `COMP-*` responsibility.
- Contract names, status names, entity links, gate/version relation, and four-attempt limit match `schema.md` and `rules.md`.
- Pure ranking does not bypass quality; job success, request success, external confirmation, traffic, and revenue remain distinct.
- Timeouts/unknown external effects go to reconciliation, not blind retry; internal idempotency is not claimed as remote idempotency.
- Checkpoints, safe stop, logs, secret boundaries, test distinctions, and public-hosting limits are explicit.
- No technology, service feature, quota, endpoint, policy approval, target, traffic, or revenue claim was invented.

## 21. Source File Responsibility and Dependency Rules

### 21.1 Single Responsibility Principle (SRP) Guidelines
Each source file in the application has one primary reason to change, oriented around domain boundaries and logical cohesion rather than rigid line-count limits:
1. **Cohesion over Arbitrary Size:** Small, tightly-coupled functions belong in the same file when they serve an identical lifecycle. Multi-responsibility monoliths are partitioned by change drivers.
2. **Persistence Boundary:** Domain and business logic modules must never execute raw SQL statements directly (`prepare(...)`, `exec(...)`). All storage access is encapsulated within dedicated repository classes.
3. **Transport Boundary:** Network calls, HTTP parsing, and protocol authentication belong exclusively to adapter clients. Core logic interacts only through stable adapter facades.
4. **Orchestration Boundary:** Coordinators and runners drive execution sequence, state transitions, and checkpoints without implementing domain business rules inline.

### 21.2 Actual Source Architecture Post-Refactor
The codebase is structured into modular layers:
- `src/core/`: Immutable constants, structured error taxonomy, and security utilities (`redactSecrets`, `generateId`, hashing).
- `src/config/`: Environment loading, configuration sanitization, and quota limit validation.
- `src/storage/`: SQLite WAL manager (`DatabaseSync`) and 9 entity repositories (`candidateRepo`, `researchRepo`, `articleRepo`, `gateRepo`, `jobRepo`, `publicationRepo`, `eventRepo`, `costRepo`, `measurementRepo`).
- `src/modules/qualityRepair/`:
  - `index.js`: High-level manager coordinating evaluation persistence, editorial status updates, and audit logging.
  - `qualityGateEvaluator.js`: Runs individual checks and applies the decision reducer (`PASS`, `RETRY`, `HOLD`).
  - `checks/`: Individual mandatory checks (`sourceTraceabilityCheck`, `accuracyConsistencyCheck`, `valueOriginalityCheck`, `headlinePolicyRiskCheck`, `technicalReadinessCheck`).
- `src/modules/adapters/wordpress/`:
  - `index.js`: Backward-compatible adapter facade delegating between mock and live clients.
  - `mockWordPressClient.js`: Deterministic in-memory simulation of remote WordPress states and network failure modes.
  - `wordpressRestClient.js`: Native HTTP client interacting with the WordPress REST API (`/wp-json/wp/v2/posts`).
- `src/modules/publication/`:
  - `index.js`: Backward-compatible facade coordinating the publication lifecycle.
  - `publicationScheduler.js`: Enforces preconditions (PASS gate, editorial approval) and creates publication jobs/records.
  - `publicationDispatcher.js`: Records dispatch intent and issues requests via the WordPress adapter.
  - `publicationReconciler.js`: Queries remote state, evaluates conclusive evidence, and confirms or holds publication.
- `src/pipeline/stages/`:
  - `candidateStage.js`: Intake, evaluation, ranking, and scoped candidate selection.
  - `researchStage.js`: Evidence retrieval, verification status validation, and checkpointing.
  - `articleStage.js`: Initial draft generation, fingerprinting, and checkpointing.
  - `qualityStage.js`: Gate evaluation, bounded repair loops (up to 3 revisions), and ceiling checks.
  - `publicationStage.js`: Scheduling, dispatch, reconciliation, and pipeline job finalization.
- `src/pipeline/runner.js`: Slim coordinator orchestrating execution flow across pipeline stages with executionId tracking and mode labeling.
- `tests/e2e/`: Focused E2E suites grouped by concern:
  - `pipelineSuccess.test.js`: Scenarios 01-03 (success paths & candidate eligibility).
  - `qualityGateAndRetry.test.js`: Scenarios 04-08 (mandatory gate failure, retry loop, ceiling HOLD, policy HOLD, re-gating).
  - `wordpressReconciliation.test.js`: Scenarios 09-16 (rejections, timeout, recovery, conflict, inconclusive HOLD).
  - `recovery.test.js`: Scenarios 17-18 (checkpoint resumption & stale lease recovery).
  - `operationalSafety.test.js`: Scenarios 19-22 (missing config, secret redaction, AI timeout, quota stop).

### 21.3 Dependency Rules and Invariants
1. **No Circular Dependencies:** Import hierarchy flows unidirectionally: CLI -> Pipeline/Runner -> Stages -> Domain Modules -> Repositories -> Core/Storage.
2. **Contract Preservation:** All public interfaces (`runPipelineForCandidate`, `evaluateVersion`, `createPost`, `queryPostEvidence`, `schedulePublication`, `dispatchPublication`, `reconcilePublication`) remain backward-compatible.
3. **Determinism:** Local test suites exercise mocks and local socket servers; production networks and real WordPress credentials are never invoked during local tests.

