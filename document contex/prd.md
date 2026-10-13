# Product Requirements Document — Mesin Artikel Otomatis V1

## 1. Document Purpose and Status

**Status:** Baseline for review — no implementation is authorized by this document.  
**Owner:** Product / content-operations decision record.  
**Scope:** Defines the minimum product required to validate an automated English-language content pipeline. It is the source of product requirements for `rules.md`, `schema.md`, `architecture.md`, and `design.md`.

Labels used below: **DECIDED** is a user-approved baseline; **VERIFIED** is a repository fact; **ASSUMPTION** remains unproven; **RECOMMENDATION** is not a decision; **TBD** needs evidence or approval.

## 2. Executive Summary

The product is a machine that discovers, researches, creates, validates, schedules, and publishes English articles to one self-hosted WordPress site. Its business purpose is to test whether an SEO-first content site can ultimately earn more from display advertising than its measurable operating costs. Google AdSense is an initial monetization target, not an assured outcome.

V1 proves the pipeline and the ability to observe organic search traction before judging revenue. It must use pure ranking to prioritize topic candidates while preserving mandatory research, quality, compliance, and publication checks. A high-ranked candidate is never automatically publishable. The smallest credible product persists work, recovers safely after interruption, avoids unintended duplicate publications, and records the evidence needed to evaluate indexing, traffic, costs, and—when available—ad revenue.

## 3. Business Context and Problem Statement

Producing useful, evidence-backed content repeatedly requires topic discovery, research, drafting, review, publication, and follow-up measurement. Manual coordination makes repeatability and learning difficult; indiscriminate automation creates risks of low-value content, unsupported claims, duplicate publication, wasted model usage, and non-compliance. The business needs an economical, auditable way to test content opportunities across relevant categories without confusing article volume with value, traffic, monetization approval, or profit.

**Problem to solve:** establish a controlled end-to-end operating capability that can turn a ranked candidate into a verified WordPress publication, retain the outcome of each stage, and create trustworthy evidence for subsequent traffic and economics decisions.

## 4. Business Objectives

| ID | Objective | Evidence of progress |
|---|---|---|
| BO-001 | Prove the technical pipeline. | A controlled candidate completes the permitted workflow to a confirmed WordPress result; interruption recovery is demonstrated. |
| BO-002 | Prove discoverability and relevant organic demand. | Public-site indexing and Search Console / analytics observations can be collected once the site is available. |
| BO-003 | Prepare a compliant monetization path. | The site can be assessed for an AdSense application; approval and revenue remain external outcomes. |
| BO-004 | Evaluate economic viability. | Measurable operating costs and actual ad revenue, when available, can be compared. |

The stages are sequential in interpretation: technical proof (A), traffic proof (B), monetization proof (C), then economic evaluation (D). A successful earlier stage is not proof of a later stage.

## 5. Target Market and Audience

**DECIDED:** Articles are written in English; the initial priority market is the United States, while readers elsewhere are allowed. The initial property is one multi-category site. Categories are explored according to opportunity; no permanent single niche is selected. Potential readers are people with an identifiable search intent, question, or practical information need that the article can answer with meaningful added value.

## 6. Business Model and Monetization

**DECIDED:** V1 uses display advertising only. AdSense is the initial target network. Affiliate marketing is out of scope. The economic intent is an operation with a plausible path to exceed operating cost and scale only when evidence supports it.

No document may represent publication as proof of traffic, AdSense approval, valid impressions, or revenue. Invalid traffic, induced/fake ad clicks, and traffic bots are prohibited.

## 7. Product Scope and Out of Scope

### In scope for the V1 MVP

1. Discover candidates from relevant categories and retain discovery context.
2. Gather and assess supporting information.
3. Rank candidates by opportunity and select in rank order.
4. Produce a topic-appropriate English draft with source links and a clear reader value proposition.
5. Run mandatory quality, evidence, policy, risk, readiness, and duplicate checks.
6. Repair recoverable failures, with one initial attempt plus at most three retries.
7. Put passing articles into a persistent publication queue and schedule them.
8. Publish to WordPress, record the request and reconcile the external result.
9. Persist status, checkpoints, failure reasons, and retry history so work can resume safely.
10. Collect available initial data for indexing, traffic, usage/cost, and later monetization evaluation.

### Explicitly out of scope for V1

- Affiliate monetization.
- Starting multiple sites without business evidence.
- Production-scale distributed infrastructure, always-on engine hosting, or complex worker fleets.
- Custom frontend work not necessary for the product proof.
- Revenue optimization based on data not yet available.
- Fixed daily publishing quotas, a universal article length, or a fixed evergreen/trend composition.

Future requests are candidates only until prioritized with evidence (section 18).

## 8. User and Operational Needs

| ID | Need |
|---|---|
| UN-001 | An operator needs to see each candidate, article, job, publication, failure reason, and next safe action. |
| UN-002 | The operator needs work to survive laptop shutdowns and resume without repeating valid work or publishing duplicates. |
| UN-003 | The operator needs aggressive opportunity exploration without fabricating facts, sources, traffic, or ad outcomes. |
| UN-004 | The operator needs usage and cost visibility sufficient to stop or adjust activity before it becomes uneconomic. |
| UN-005 | A reader needs a relevant, readable answer whose title, claims, sources, and practical value are aligned. |

## 9. Core End-to-End Workflow

1. Discover and persist candidate topics and their origin.
2. Deduplicate obvious equivalent candidates; preserve a traceable decision.
3. Assess opportunity signals and rank candidates. Ranking determines processing order only.
4. Select the highest eligible candidate and research its planned claims.
5. Verify sufficient, traceable evidence at a depth proportionate to risk.
6. Create a versioned article that uses the research and provides clear value.
7. Run the mandatory quality gate. `PASS` may progress; `RETRY` may be repaired; `HOLD` stops automatic progression.
8. Re-check each repaired version. At most four total attempts are allowed.
9. Queue and schedule a passing, unchanged article for WordPress.
10. Send the publication request, retain the outcome, and reconcile WordPress state before claiming success.
11. Record operational results and available search, traffic, cost, and revenue observations.

## 10. Functional Requirements

| ID | Requirement |
|---|---|
| FR-001 | The system shall discover candidates across relevant categories and save their origin/context, core topic, target language/market, and discovery time. |
| FR-002 | The system shall identify obvious duplicate or materially equivalent candidates and retain the decision to merge, skip, or continue. |
| FR-003 | The system shall order candidates through pure opportunity ranking using relevant demand, trend, reader-need, ethical-engagement, competition, research-cost, value-add, and SEO signals when available. No unapproved numeric threshold may replace the ranking order. |
| FR-004 | The system shall retain a distinct feasibility decision for each candidate; rank does not authorize publication. |
| FR-005 | The system shall gather traceable research sufficient for planned material claims and record missing or conflicting evidence. |
| FR-006 | The system shall create a topic-appropriate English article with a clear title-to-content relationship, readable structure, and declared use of facts, inference, opinion, or uncertainty where relevant. |
| FR-007 | The system shall keep article versions distinct and associate each quality result with the exact version examined. |
| FR-008 | The system shall run mandatory quality checks before automatic publication: source traceability, material-claim support, accuracy/consistency, value/originality, reader relevance, headline alignment, applicable policy, risk depth, technical readiness, and duplication. |
| FR-009 | The system shall return and persist `PASS`, `RETRY`, or `HOLD` with stage-specific reasons. An aggregate score, if later configured, cannot override a failed mandatory check. |
| FR-010 | The system shall retry only recoverable failures, re-run applicable checks after every repair, and enforce one initial attempt plus no more than three retries. |
| FR-011 | The system shall place only passing, current article versions in a persistent WordPress publication queue with configurable scheduling. |
| FR-012 | The system shall record publication attempts and distinguish request submission, response receipt, external article discovery, and confirmed external publishing status. |
| FR-013 | The system shall reconcile uncertain publication outcomes before sending a potentially duplicate request. |
| FR-014 | The system shall persist job state, checkpoints, attempts, relevant outputs, and failure information so eligible work can resume after interruption. |
| FR-015 | The system shall expose auditable operational events for selection, skipped candidates, research failure, quality decisions, retries, holds, quota stops, publication, and recovery. |
| FR-016 | The system shall collect available Search Console, analytics, cost/usage, and ad-revenue observations while preserving their actual aggregation level and availability. |

## 11. Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-001 | Critical job state shall not rely only on process memory. |
| NFR-002 | Restart/recovery shall use persisted status and valid checkpoints and shall not silently discard pending work. |
| NFR-003 | Repeated processing and external timeout handling shall be designed to prevent unintended duplicate articles or publications. |
| NFR-004 | The pipeline shall stop or defer new work safely when configured quota, budget, or resource limits are reached; queued work remains recoverable. |
| NFR-005 | External providers, sources, and WordPress shall be treated as fallible; timeouts, invalid results, authentication/configuration failures, and unknown outcomes are observable. |
| NFR-006 | Secrets shall be separate from articles, ordinary records, and logs; diagnostic output shall not expose them. |
| NFR-007 | The MVP shall be operable on a laptop available only for several hours per day; a public site must not depend on that laptop once real traffic testing starts. |
| NFR-008 | Technology and paid services shall remain proportionate to validation needs; free options are preferred where legally and operationally suitable. |

## 12. Quality, Content Value, and Compliance Requirements

| ID | Requirement |
|---|---|
| QCR-001 | Material factual claims shall be supported by traceable sources that actually support the claim; fabricated sources, quotations, dates, figures, names, and attributions are forbidden. |
| QCR-002 | Verification depth shall be proportional to claim and topic risk. Material uncertainty must be stated appropriately or result in `HOLD`. |
| QCR-003 | Each article shall add value through useful synthesis, explanation, practical answer, grounded comparison, or clearly framed analysis; paraphrase alone is insufficient. |
| QCR-004 | Headlines may use ethical reader engagement but shall not promise absent content, make unsupported sensational claims, create false urgency, or mislead. |
| QCR-005 | Content and publication shall comply with applicable publication and monetization policies; policies not verified from current official sources remain unverified rather than assumed. |
| QCR-006 | The product shall not use invalid traffic or manipulate ad clicks. |

## 13. Success Criteria and Acceptance Tests

| ID | Testable criterion | Result that proves it / failure condition |
|---|---|---|
| AC-001 | Controlled end-to-end technical test | One candidate moves from discovery through a passing gate to a WordPress test result whose external status is independently confirmed. Request success alone fails this criterion. |
| AC-002 | Mandatory-gate protection | An article with a failed mandatory check is not automatically queued or published. |
| AC-003 | Retry bound | A recoverable failure receives no more than one initial attempt plus three retries; a still-failing case becomes `HOLD`. |
| AC-004 | Recovery | Interrupt after a persisted checkpoint, restart, and demonstrate continuation from valid state without silently restarting all stages. |
| AC-005 | Duplicate protection | Re-run/recovery or a timeout scenario does not create an unintended second WordPress publication. |
| AC-006 | Honest external state | A lost/ambiguous response remains unknown or under reconciliation, not recorded as confirmed publication. |
| AC-007 | Traffic observability | Once the public site and authorized data sources exist, indexing and organic-search/analytics observations can be recorded without asserting they already exist. |
| AC-008 | Economic observability | When measurable cost and revenue data exist, they can be compared while distinguishing actual values from estimates. |

AC-001 proves initial technical capability only. It neither proves absence of all bugs nor a profitable business model.

## 14. Metrics and Measurement Plan

| Group | Measures | Decision supported | Target |
|---|---|---|---|
| Technical | pipeline outcomes, retry count, permanent failures, pending jobs, confirmed publication and reconciliation outcomes | fix reliability, recovery, and duplicate risks | TBD — baseline data required |
| Editorial | gate pass/retry/hold outcomes, source failures, value/duplication findings | refine research and content process | TBD — review evidence required |
| SEO | indexed pages, impressions, organic clicks, CTR, performance by article/category where data permits | assess topic/category choices and traffic proof | TBD — public-site data required |
| Economic | identifiable model/hosting/domain/service cost, actual ad revenue, measured net result | continue, reduce, or scale activity | TBD — cost and revenue data required |
| Capacity | elapsed work time, available quota/resource use, completed jobs within availability windows | set sustainable operating cadence | TBD — operational observation required |

Operational review occurs monthly. A 60–90-day period is an initial evaluation checkpoint, not a promise that SEO results will be conclusive by then. Category expansion, reduction, or site separation considers data and article age.

## 15. Constraints and Dependencies

**VERIFIED:** the current repository contains only the five requested documentation placeholders; no codebase or official technical stack is available to constrain implementation.  
**DECIDED constraints:** local MVP work first; WordPress self-hosted target; laptop availability is limited; public traffic testing needs independently available public hosting; costs should remain near Rp0 during validation; provider terms and limits must be observed.  
**Dependencies:** a configured WordPress test environment, later public WordPress hosting/domain, permitted AI/provider access, reachable research sources, and authorized Search Console/analytics/monetization data as applicable. Their actual availability is not yet verified.

## 16. Risks and Mitigations

| ID | Risk | Mitigation / response |
|---|---|---|
| RISK-001 | Articles are not indexed or do not gain organic traffic. | Measure honestly after public availability; evaluate topic/category evidence rather than assume publication equals demand. |
| RISK-002 | Content has too little differentiation or reader value. | Require value/originality gate findings and retain holds for remediation. |
| RISK-003 | Claims are wrong, stale, or unsupported. | Trace claim-to-source evidence; risk-proportionate verification; hold unresolved material uncertainty. |
| RISK-004 | Monetization approval is rejected or delayed. | Treat approval as external; do not make revenue-dependent technical claims. |
| RISK-005 | Search/advertising policy changes. | Verify applicable current official policy before enforcing a policy-specific decision; retain reviewability. |
| RISK-006 | Quota/provider/model limits interrupt work. | Track availability, safely defer new work, retain pending jobs, and do not evade limits. |
| RISK-007 | Laptop shutdown loses work or blocks continuity. | Persist checkpoints; separate public-site availability from local engine operation. |
| RISK-008 | Publication timeout produces a duplicate. | Retain operation identity and reconcile WordPress before re-sending. |
| RISK-009 | Costs rise without business value. | Record known actual/estimated cost and review monthly before adding capacity. |
| RISK-010 | Domain/public infrastructure is unsuitable. | Validate hosting/domain readiness before traffic or monetization claims; keep status open. |

## 17. Assumptions and Open Questions

### Assumptions

| ID | Assumption | Effect if false |
|---|---|---|
| ASM-001 | A legally permitted source set and model access will be available for an MVP. | Discovery, research, or generation may need redesign. |
| ASM-002 | A self-hosted WordPress test environment can be configured. | AC-001 cannot be completed. |
| ASM-003 | A stable public hosting/domain route can be arranged before traffic testing. | Stage B cannot be measured credibly. |

### Open questions

| ID | Question |
|---|---|
| OPEN-001 | Which discovery and research sources are permitted, accessible, and sufficiently reliable for the intended categories? |
| OPEN-002 | What policy sources, review cadence, and risk taxonomy will be verified before live publication? |
| OPEN-003 | Which WordPress authentication/publication capabilities and reconciliation fields are available in the chosen environment? |
| OPEN-004 | Which persistence technology and scheduling mechanism fit the eventual repository and MVP environment? |
| OPEN-005 | What configured budget/quota stop values and notification channels should the operator approve? |
| OPEN-006 | Which analytics, Search Console, and revenue-data permissions become available, and at what aggregation level? |

## 18. Future Expansion Candidates

These are not V1 scope: multi-site orchestration; category/site splitting after evidence; parallel/distributed workers; always-on engine hosting; advanced experiment and revenue optimization; multi-provider abstraction beyond a demonstrated need; custom dashboards; affiliate programs. **RECOMMENDATION:** evaluate each only after technical reliability, public traffic evidence, cost observations, and an explicit business case.

## 19. Decision Log

| ID | Status | Decision / finding | Source or rationale |
|---|---|---|---|
| DEC-001 | DECIDED | V1 monetizes only through display advertising; AdSense is a target, not a guarantee. | User baseline |
| DEC-002 | DECIDED | English content; US priority; one multi-category site; SEO-first; self-hosted WordPress. | User baseline |
| DEC-003 | DECIDED | Pure ranking orders candidates, while mandatory checks determine feasibility/publication. | User baseline; FR-003–FR-009 |
| DEC-004 | DECIDED | Retry limit is one initial attempt plus at most three retries; re-check after repair; unresolved work is `HOLD`. | User baseline; FR-010 |
| DEC-005 | DECIDED | Pipeline/traffic proof precedes revenue evaluation. | User baseline; BO-001–BO-004 |
| DEC-006 | VERIFIED | No existing code or documentation content was found in the repository at preparation time. | Repository inspection |
| DEC-007 | OPEN_DECISION | Persistence, queue/scheduler, model/provider adapter, and hosting technologies are not selected. | No codebase/approved stack evidence |

### Internal consistency check

- Each FR/NFR/QCR supports V1 proof rather than article volume.
- Ranking is separated from eligibility and quality gate outcomes.
- Technical, traffic, monetization, and economic evidence are distinct.
- All acceptance tests avoid invented targets and state failure conditions.
- No policy, provider capacity, traffic, revenue, approval, or technology claim is presented as verified without evidence.
