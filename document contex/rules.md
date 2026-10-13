# Operational Rules — Mesin Artikel Otomatis V1

## 1. Purpose and Scope

**Status:** Baseline operational rules for review.  
This document turns the product requirements in `prd.md` into mandatory behaviors, decision logic, quality controls, and failure boundaries. It does not select a database, API shape, library, or code layout. `schema.md` defines data contracts; later documents define architecture and implementation.

## 2. Authority and Rule Precedence

The decision order is: (1) approved user business decisions, (2) `prd.md`, (3) this document, then (4) later technical recommendations. A conflict must retain both source references, describe impact, and become `OPEN_DECISION`; it must not be silently resolved by code or a later document.

## 3. Business and Product Invariants

| ID | Invariant | PRD reference |
|---|---|---|
| INV-B-001 | V1 uses display advertising only; AdSense is a target, never a presumed approval or revenue source. | FR-016, QCR-006 |
| INV-B-002 | English content targets the US first, uses one multi-category site, and follows SEO-first distribution through self-hosted WordPress. | FR-001, FR-011 |
| INV-B-003 | Pure ranking determines priority only; it cannot bypass feasibility, mandatory checks, or publication controls. | FR-003, FR-004, FR-008 |
| INV-B-004 | Article volume, word count, a polished style, or a quality score alone does not prove reader value or publication eligibility. | QCR-003, FR-009 |
| INV-B-005 | No article automatically publishes unless its current version has `PASS` for every applicable mandatory check. | FR-007–FR-011 |
| INV-B-006 | The retry ceiling is one initial attempt and three retries. Unresolved or non-recoverable work becomes `HOLD`. | FR-010, AC-003 |
| INV-B-007 | Internal job state, WordPress request state, WordPress external state, and business outcomes have separate meanings. | FR-012–FR-016 |
| INV-B-008 | External request success alone cannot prove external publication. | FR-012, AC-006 |
| INV-B-009 | Facts, sources, quotations, engagement signals, traffic, costs, and revenue must not be fabricated or represented as confirmed without evidence. | QCR-001–QCR-006 |

## 4. Rule ID and Classification

Each `RULE-*` has a stable ID, purpose, trigger, required behavior, failure result, and PRD trace. **Mandatory** rules apply whenever their trigger holds. **Conditional** rules apply only when stated preconditions hold. **Recommendation** rules are non-binding and cannot masquerade as product decisions.

## 5. Topic Discovery and Ranking Rules

| ID | Class / trigger | Required behavior and pass condition | Failure / action | Trace |
|---|---|---|---|---|
| RULE-001 | Mandatory; candidate found | Save core topic/question, discovery origin/context, language/market, time, and available opportunity context before further processing. | Missing identity/context: do not rank; record validation failure. | FR-001, NFR-001 |
| RULE-002 | Mandatory; comparable candidate exists | Detect clear topical equivalence using more than title. Link, merge, skip, or retain with a reason; do not create an unexplained duplicate. | Uncertain equivalence may remain separate with uncertainty recorded. | FR-002, AC-005 |
| RULE-003 | Mandatory; candidates are prioritized | Rank candidates in relative opportunity order using available relevant signals. A rank is not a pass/fail threshold and does not prove eligibility. | Missing signal data must be recorded; no invented value is used. | FR-003, FR-004 |
| RULE-004 | Mandatory; selecting next work | Consider the highest ranked candidate that is not held, skipped, duplicated, quota-blocked, or otherwise ineligible. If it fails later checks, repair/hold it and allow the next eligible candidate to progress. | Never force publication to preserve rank order. | FR-003, FR-004 |
| RULE-005 | Conditional; discovery source unavailable | Preserve the source failure, defer or hold only affected discovery work, and do not infer missing results. | Retry only when error is plausibly temporary and attempts remain. | FR-014, NFR-005 |
| RULE-006 | Mandatory; collection | Collect only context needed to assess opportunity, research, quality, recovery, or business measurement. | Unneeded sensitive/personal data must not be retained. | NFR-006 |

## 6. Research and Source Verification Rules

| ID | Class / trigger | Required behavior and pass condition | Failure / action | Trace |
|---|---|---|---|---|
| RULE-007 | Mandatory; material factual claim planned | Attach traceable source evidence that supports that specific claim, including access/check time where relevant. | Unsupported material claim: remove/qualify it, research again, or return `HOLD`. | FR-005, QCR-001 |
| RULE-008 | Mandatory; changing, high-impact, or risky claim | Increase verification depth in proportion to risk; assess source currency and conflict. | Unresolved material conflict/uncertainty is disclosed only when safe and useful; otherwise `HOLD`. | QCR-002 |
| RULE-009 | Mandatory; source use | Never invent quotations, figures, dates, names, attributions, URLs, or evidence. Source count is not a substitute for relevance. | Fabrication or untraceable evidence is a non-recoverable integrity failure for that version and requires `HOLD`. | QCR-001, QCR-005 |
| RULE-010 | Conditional; source content accessed | Store only the minimum reference, evidence summary, supported claim mapping, conflict/missing-evidence finding, and timing needed for audit; do not assume full external copies are permitted or necessary. | Insufficient evidence is recorded explicitly. | FR-005, NFR-006 |

## 7. Article Value and Originality Rules

| ID | Class / trigger | Required behavior and pass condition | Failure / action | Trace |
|---|---|---|---|---|
| RULE-011 | Mandatory; draft created | State and assess a clear reader value: useful synthesis, explanation, practical answer, grounded comparison, or labeled analysis. Format and length follow the topic need, not a universal template. | Paraphrase-only, unfocused, or non-responsive draft is `RETRY` if repairable, otherwise `HOLD`. | FR-006, QCR-003 |
| RULE-012 | Mandatory; content reuse check | Compare the draft/topic with existing site content sufficiently to detect unintended near-duplicate content or a redundant publication. | Duplicate risk blocks automatic publication pending repair, merge, or `HOLD`. | FR-008, FR-013 |
| RULE-013 | Mandatory; claim expression | Distinguish supported fact, reasoned inference, opinion, and unresolved uncertainty in language and sourcing. | A material certainty mismatch fails the relevant evidence/accuracy check. | FR-006, QCR-001 |

## 8. Headline and Reader Engagement Rules

| ID | Class / trigger | Required behavior and pass condition | Failure / action | Trace |
|---|---|---|---|---|
| RULE-014 | Mandatory; headline selected | Headline accurately represents what the current article answers and any stated benefit or novelty can be supported. Ethical curiosity is permitted when answered by the article. | Misleading promise, false urgency, omission intended to deceive, or unsupported sensational claim must be repaired or held. | QCR-004, FR-008 |
| RULE-015 | Mandatory; performance review | Treat CTR as observation for learning, not authority to weaken accuracy, sourcing, relevance, or policy compliance. | No automatic headline change may introduce a violation. | QCR-004, FR-016 |

## 9. Article Generation Rules

| ID | Class / trigger | Required behavior and pass condition | Failure / action | Trace |
|---|---|---|---|---|
| RULE-016 | Mandatory; generation | Use relevant research, preserve article focus, provide readable structure, and retain the generated article as a distinct version before gate evaluation. | Empty, truncated, off-topic, or malformed output is a generation failure; retry only if recoverable. | FR-006, FR-007 |
| RULE-017 | Mandatory; draft revision | A material change creates/identifies a new article version and invalidates prior gate approval for the changed matter. | The changed version cannot enter publication until re-gated. | FR-007, FR-008 |
| RULE-018 | Mandatory; provider output | Treat model output as untrusted draft content, not independent proof of facts or policy compliance. | Validate against research and rules before use. | QCR-001, NFR-005 |

## 10. Quality Gate Rules

| ID | Check | `PASS` condition | `RETRY` condition | `HOLD` condition | Trace |
|---|---|---|---|---|---|
| RULE-019 | Sources and claims | Every applicable material claim has suitable traceable support. | Specific support can realistically be obtained or claim repaired. | Evidence is inadequate, fabricated, or material uncertainty cannot be resolved safely. | FR-005, FR-008 |
| RULE-020 | Accuracy and consistency | Claims, title, body, citations, language, category, and stated uncertainty do not materially conflict. | A localized contradiction can be corrected. | Material unreconcilable or integrity issue remains. | FR-006, FR-008 |
| RULE-021 | Value, relevance, originality | Clear reader value exists and unintended duplication is absent/acceptably resolved. | Draft can be made useful, focused, or distinct. | It remains low-value, redundant, or impermissibly derivative. | QCR-003, FR-008 |
| RULE-022 | Headline, policy, and risk | Headline is aligned; applicable policy/risk evidence supports release. | Correctable wording/structure/policy issue. | Prohibited/unknown material risk or policy deficiency cannot be automatically resolved. | QCR-004–QCR-006, FR-008 |
| RULE-023 | Technical publication readiness | Current version is complete, queued only once, and has all required publication metadata/configuration references. | Correctable data/configuration issue. | Identity or integrity cannot be established safely. | FR-011–FR-014 |
| RULE-024 | Gate decision | Return `PASS` only when all applicable mandatory checks pass; return `RETRY` only for a defined recoverable finding; return `HOLD` otherwise. Optional aggregate scoring may inform review but cannot override failed checks. | N/A | N/A | FR-009, AC-002 |

## 11. Status and Decision Rules

| ID | Status | Meaning and consequence | Trace |
|---|---|---|---|
| RULE-025 | `PASS` | All applicable mandatory checks for the current item/version pass. It may move to its next allowed stage; it is not a claim of business success. | FR-009 |
| RULE-026 | `RETRY` | A documented, bounded, automatically addressable failure exists. The system records attempt/finding, performs one defined repair path, then rechecks. | FR-009, FR-010 |
| RULE-027 | `HOLD` | Automatic progression is prohibited because failure is permanent, unsafe, unresolved, or retry ceiling reached. Retain stage, evidence, reason, and required operator decision. | FR-009, FR-014 |
| RULE-028 | unknown external state | A WordPress outcome not independently confirmed remains subject to reconciliation; it is neither a confirmed success nor a safe retry target. | FR-012, FR-013 |

## 12. Retry and Recovery Rules

| ID | Class / trigger | Required behavior | Trace |
|---|---|---|---|
| RULE-029 | Mandatory; any attempt | Maintain an attempt count. Allow one initial attempt and at most three retries, with a relevant check after every repair. | FR-010, AC-003 |
| RULE-030 | Mandatory; failure classification | Distinguish temporary technical failure, repairable generation/quality issue, source/policy failure, and uncertain external effect. Retry only the first two when a defined remedy exists. | FR-010, NFR-005 |
| RULE-031 | Mandatory; interruption/restart | Persist valid stage output and checkpoint before advancing. On restart, resume eligible work from valid state; do not erase failure evidence or redo valid work without a reason. | FR-014, AC-004 |
| RULE-032 | Mandatory; retry with external effect | Before retrying an external publication operation, inspect persisted operation identity and reconcile possible prior effect. | FR-012–FR-014, AC-005 |

## 13. WordPress Publication Rules

| ID | Class / trigger | Required behavior | Trace |
|---|---|---|---|
| RULE-033 | Mandatory; queue entry | Only current-version `PASS` articles enter the scheduled publication queue. A changed article needs a current passing gate result. | FR-011, FR-007 |
| RULE-034 | Mandatory; publication attempt | Record target, article/version identity, operation identity, request time, available response, and error safely before making a success claim. | FR-012, NFR-003 |
| RULE-035 | Mandatory; result handling | Distinguish submitted/requested, response received, external article found, expected external state confirmed, failed, and unknown/reconciliation-needed. | FR-012, AC-006 |
| RULE-036 | Mandatory; timeout/conflict | Reconcile WordPress before a new send where an earlier request may have taken effect. If reconciliation cannot establish a safe state, retain `HOLD`/manual action rather than guess. | FR-013, AC-005 |

## 14. Duplicate Prevention and State Integrity

| ID | Class / trigger | Required behavior | Trace |
|---|---|---|---|
| RULE-037 | Mandatory; creation/update | Preserve stable identities for candidate, article, version, job, and publication operation; use them—not title alone—to detect and explain duplicate work. | FR-002, FR-007, FR-014 |
| RULE-038 | Mandatory; transition | Save the result and transition reason together sufficiently for audit/recovery. Do not overwrite meaningful prior result/history with a retry. | FR-014, FR-015 |
| RULE-039 | Mandatory; concurrent/repeated trigger | A second trigger may not independently advance the same active logical job unless the architecture establishes a safe ownership/recovery path. | NFR-003, FR-014 |

## 15. Quota, Cost, and Safe Stop Rules

| ID | Class / trigger | Required behavior | Trace |
|---|---|---|
| RULE-040 | Mandatory; usage/cost available | Attribute known usage/cost to the appropriate operation where possible and label values actual, estimated, or unavailable. | FR-016 |
| RULE-041 | Mandatory; configured operational limit reached | Stop/defer new work safely, retain queue and checkpoint state, record reason/time, and resume only when allowed. Do not fabricate a limit where none is configured. | NFR-004, AC-008 |
| RULE-042 | Mandatory; provider limits | Respect provider terms and rate limits; never rotate accounts or otherwise evade a limit. Avoid repeated requests that cannot succeed before the limit resets. | NFR-005, NFR-008 |

## 16. Logging and Notification Rules

| ID | Class / trigger | Required behavior | Trace |
|---|---|---|
| RULE-043 | Mandatory; operational event | Retain safe, traceable event context: time, stage, outcome/reason, relevant identities, attempt, and recovery/action state for selection, research, gate, retry, hold, quota, publication, reconciliation, and restart. | FR-015, NFR-001 |
| RULE-044 | Mandatory; logging | Do not place passwords, tokens, API keys, or unnecessary sensitive data in logs or normal content records. | NFR-006 |
| RULE-045 | Conditional; notification configured | Notify for blocked processing, `HOLD`, unresolved publication, integrity risk, or action requiring intervention. Routine events should remain queryable but not generate noise. | FR-015 |

## 17. Content and Monetization Compliance

| ID | Required behavior | Trace |
|---|---|---|
| RULE-046 | Do not create invalid traffic, fake/induced ad clicks, fabricated evidence, misleading titles, or mass low-value content to pursue revenue. | QCR-001–QCR-006 |
| RULE-047 | Do not impose a blanket category ban without a concrete policy/risk basis; apply evidence and verification depth proportionate to actual risk. | QCR-002, QCR-005 |
| RULE-048 | A policy rule is enforceable as current only after a current official source is verified and its review time/source is retained. Until then, label it unverified rather than invent certainty. | QCR-005 |

## 18. Testable Examples

| Scenario | Expected result | Rules |
|---|---|---|
| An article has complete evidence, reader value, aligned headline, and no duplication finding. | Current version receives `PASS`; it may be queued, not yet called published. | RULE-019–024, RULE-033 |
| A main factual claim has no traceable supporting source. | Repair/remove/qualify if feasible; otherwise `HOLD`; no publication. | RULE-007–010, RULE-019 |
| Highest-ranked candidate lacks feasible evidence. | Its rank remains historical; it is retried/held by rule, and the next eligible candidate may advance. | RULE-003–004, RULE-024 |
| Model output is truncated but a repair operation is defined. | Record generation error; retry within ceiling and re-run the gate. | RULE-016, RULE-029–030 |
| Same issue persists after attempt four. | Record history and set `HOLD`; no fifth automatic try. | RULE-026–027, RULE-029 |
| WordPress request times out after send. | State is unknown; reconcile before another send; do not record confirmed publication. | RULE-028, RULE-032, RULE-035–036 |
| Quota limit is reached with queued jobs. | New work pauses safely; pending work remains recoverable and a quota event is recorded. | RULE-041–043 |
| Process stops after research checkpoint. | Restart resumes valid next stage and preserves research/failure history. | RULE-031, RULE-038 |
| Same candidate is rediscovered. | Compare identity/context; link/merge/skip or retain reasoned exception. | RULE-002, RULE-037 |

## 19. Open Decisions and Unverified Policies

| ID | Open item | Impact |
|---|---|---|
| OPEN-R-001 | Approved source list, source-access method, and risk taxonomy. | Determines operational verification depth. |
| OPEN-R-002 | Current official publication/AdSense policy sources and review cadence. | Needed before policy-specific live enforcement. |
| OPEN-R-003 | Allowed model-provider capabilities, cost/usage data, and configured quota/budget stop values. | Determines safe-stop and observability configuration. |
| OPEN-R-004 | WordPress authentication and query/reconciliation capabilities. | Determines exact publication confirmation procedure. |
| OPEN-R-005 | Notification channel/escalation ownership. | Determines delivery, not the required event history. |

## 20. Traceability to PRD

| PRD area | Rule groups |
|---|---|
| FR-001–FR-004 | RULE-001–006 |
| FR-005–FR-007 | RULE-007–018 |
| FR-008–FR-010 | RULE-019–032 |
| FR-011–FR-013 | RULE-033–036 |
| FR-014–FR-016 | RULE-031, RULE-037–045 |
| NFR-001–NFR-008 | RULE-031–045 |
| QCR-001–QCR-006 | RULE-007–015, RULE-019–024, RULE-046–048 |
| AC-001–AC-008 | RULE-024, RULE-029–036, RULE-041 and examples |

### Internal consistency check

The rule set preserves pure ranking while blocking it from overriding mandatory gates; keeps technical recovery distinct from business outcomes; applies exactly the agreed retry ceiling; makes unknown WordPress outcomes reconcilable rather than successful; and avoids invented policy thresholds, costs, targets, technologies, or provider capabilities.
