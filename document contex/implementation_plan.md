# IMPLEMENTATION PLAN — Mesin Artikel Otomatis V1

## 1. DOCUMENT PURPOSE AND STATUS

**Status:** Rencana implementasi untuk ditinjau; belum ada implementasi yang dibuktikan selesai.  
**Scope:** Mengubah baseline produk menjadi urutan pekerjaan teknis, pengujian, blocker, dan kriteria selesai untuk MVP dari discovery sampai WordPress publication yang dikonfirmasi/direkonsiliasi. Dokumen ini tidak mengubah `prd.md`, `rules.md`, `schema.md`, `architecture.md`, atau `design.md`; tidak memilih teknologi yang belum disetujui; dan bukan prompt implementasi.

Sumber kontrak: `prd.md` menetapkan kebutuhan/acceptance; `rules.md` menetapkan perilaku wajib; `schema.md` menetapkan entitas, status, dan invariants; `architecture.md` menetapkan batas komponen/topologi; `design.md` menetapkan modul, kontrak, dan strategi uji. Ketika kondisi repositori aktual nantinya berkonflik dengan rencana ini, kontrak sumber tetap diutamakan dan konflik harus dicatat sebelum diubah.

## 2. EXECUTIVE SUMMARY

Implementasi dimulai dengan audit keputusan eksternal dan fondasi yang belum ada, kemudian membangun state persisten serta orchestration sebelum menjalankan tahapan konten. Urutan ini mencegah pipeline AI/WordPress berjalan tanpa identitas stabil, checkpoint, batas retry, atau bukti publikasi. Setelah itu, discovery/ranking, riset/evidence, versioning artikel, quality gate, dan bounded repair dibangun sebagai modul terpisah secara logis. Integrasi WordPress dan rekonsiliasi datang setelah kontrak internal dapat diuji. Observability, quota/cost control, dan measurement mendukung operasi tetapi tidak menjadi alasan untuk mengklaim trafik atau pendapatan.

Kondisi selesai yang dituju terbagi empat: core implementation complete, mock E2E verified, external integration verified di lingkungan aman, lalu production readiness assessed. Keempatnya bukan bukti traffic, persetujuan AdSense, atau profit. Rencana memakai bentuk modular monolith yang **PROPOSED** (`ADR-001`) dan menyebut batas modul/kontrak, bukan path kode atau dependency final.

## 3. CURRENT REPOSITORY STATE

### Hasil audit terverifikasi

**Root yang diaudit:** `C:\main builder\project\article automation\article automation T`. Audit read-only dan enumerasi rekursif pada root ini menemukan hanya folder `document contex` dengan enam Markdown: lima baseline T (`prd.md`, `rules.md`, `schema.md`, `architecture.md`, `design.md`) dan file target ini. Nama acuan arsitektur yang ditemukan adalah tepat `architecture.md`; tidak ada variasi ejaan atau duplikat yang ditemukan. Tidak ada source code, manifest, konfigurasi, storage, test, maupun metadata `.git` yang terlihat di root tersebut.

| Area | Status | Bukti / konsekuensi perencanaan |
|---|---|---|
| Baseline dokumentasi | **Tersedia dan dibaca** | Lima file di `document contex` ada, tidak kosong, dan menjadi baseline T. |
| Source code / entry point | **Belum tersedia** | Audit tree hanya menemukan lima Markdown; struktur modul harus dibuat pada fase implementasi awal setelah pilihan runtime. |
| `package.json`, lockfile, manifest | **Belum tersedia** | Tidak ada stack/dependency yang boleh diasumsikan atau dimodifikasi dalam tugas perencanaan ini. |
| Storage/database/migration | **Belum tersedia** | Persistence, transaksi, backup, dan locking adalah blocker desain fisik. |
| Queue, scheduler, orchestration | **Belum tersedia** | `ENTITY-006`, `STATUS-004`, dan `INV-010–011` belum mempunyai implementasi. |
| AI/model, discovery/research adapter | **Belum tersedia** | Penyebutan lingkungan pengguna bukan bukti adapter, akses, atau terms yang valid. |
| Article generation, versioning, quality gate | **Belum tersedia** | Tidak ada implementasi yang dapat diklaim parsial atau teruji. |
| WordPress adapter/reconciliation | **Belum tersedia** | Target, auth, API, dan query capability belum diverifikasi. |
| Logging, error handling, secrets, cost tracking | **Belum tersedia** | Hanya kontrak/persyaratan dokumenter yang ada. |
| Tests/test framework/CI | **Belum tersedia** | Strategi test harus disiapkan bersama pilihan runtime; tidak ada test yang dapat diklaim lulus. |
| Environment/runtime configuration | **Belum tersedia** | Tidak ada file konfigurasi yang diaudit; kredensial/target eksternal tidak boleh diasumsikan ada. |
| Git state | **Tidak dapat diverifikasi** | Tidak ada metadata `.git` ditemukan pada root yang diaudit; status working tree/commit tidak dapat dinyatakan clean/dirty. |

Tidak ditemukan implementasi parsial yang dapat dipakai ulang. Jadi seluruh fitur V1 berstatus **belum tersedia**, bukan “tersedia tetapi belum teruji”. Tidak ada basis untuk merencanakan migrasi dari sistem lama atau untuk melewati fase fondasi.

### Kesenjangan paling material

1. `ADR-006` / `OPEN-S-001` / `OPEN-D-002`: persistence, transaksi, queue/scheduler, safe claim/lease, backup, dan restore belum memiliki pilihan fisik.
2. `ADR-007` / `OPEN-S-003` / `OPEN-D-003`: WordPress test target, autentikasi, pola publikasi, dan rekonsiliasi belum tersedia atau diverifikasi.
3. `OPEN-R-001–005`, `OPEN-A-004–006`, dan `OPEN-D-004–006`: sumber riset, kebijakan resmi, provider, limit biaya/kuota, notifikasi, serta measurement belum ditentukan.
4. Tidak ada scaffold proyek/test harness, sehingga implementasi tidak boleh langsung memanggil provider atau WordPress.

## 4. REQUIREMENTS TRACEABILITY

| Baseline utama | Kontrak/rule terkait | Fase yang memenuhinya | Bukti minimum |
|---|---|---|---|
| FR-001–004: candidate, dedupe, pure ranking, eligibility terpisah | RULE-001–006; ENTITY-001; CONTRACT-001–002; INV-001–002 | PH-03, PH-04 | Unit + integration test menunjukkan rank tidak mengubah publishability. |
| FR-005: research traceability | RULE-007–010; ENTITY-002; CONTRACT-003 | PH-05 | Claim-to-evidence trace dan hold saat evidence material tidak cukup. |
| FR-006–007: article/value/versioning | RULE-011–018; ENTITY-003–004; CONTRACT-004; INV-003, INV-008 | PH-06 | Versi baru, fingerprint, research refs, invalidasi gate setelah material change. |
| FR-008–010: mandatory gate/retry/hold | RULE-019–032; ENTITY-005–006; CONTRACT-005–006; INV-009–010 | PH-07 | Semua check wajib, recheck tiap repair, maksimal empat attempt. |
| FR-011–013: queue, publication, reconciliation | RULE-033–036; ENTITY-007; CONTRACT-007–009; INV-004–005, INV-012 | PH-08 | Tidak ada dispatch tanpa pass; timeout masuk reconciliation, bukan blind retry. |
| FR-014–015: checkpoint, recovery, audit | RULE-031, RULE-037–045; ENTITY-006/008; INV-006–007, INV-011, INV-014 | PH-02, PH-03, PH-09 | Restart/claim/audit tests dan log tanpa secret. |
| FR-016: cost, SEO/analytics/revenue measurement | RULE-040–042; ENTITY-009–010; CONTRACT-010; INV-013 | PH-09, PH-10 | Nilai actual/estimated/unavailable dan scope/periode nyata. |
| NFR-001–008; AC-001–008 | ADR-001–007; AP-001–007; DD-001–006 | Semua fase, terutama PH-11–12 | Matriks E2E dan readiness assessment terpisah dari hasil bisnis. |
| QCR-001–006; RULE-046–048 | MOD-003/005/010; COMP-003/005/009 | PH-05, PH-07, PH-09 | Evidence/policy finding, hold, audit, dan tidak ada mekanisme invalid traffic. |

## 5. IMPLEMENTATION SCOPE

### In scope V1

- Scaffold aplikasi modular sesuai keputusan teknologi yang disetujui.
- Kontrak data dan persistence untuk `ENTITY-001`–`ENTITY-010`, dengan invariant prioritas tinggi.
- Orchestration/persistent queue, checkpoint, retry, safe stop, recovery, dan audit trail.
- Candidate discovery, normalization/deduplication, pure ranking, research/evidence, article-version workflow, quality gate, bounded repair, `PASS`/`RETRY`/`HOLD`.
- WordPress test adapter, dispatch intent, outcome capture, remote verification/reconciliation, dan duplicate protection.
- Konfigurasi/secret boundaries, logging, usage/cost records, serta kemampuan mengimpor measurement ketika otorisasi eksternal tersedia.
- Unit, integration, recovery, mock, controlled E2E, dan external integration tests sesuai fase.

### Out of scope

Affiliate marketing, multi-site orchestration, distributed workers, external message broker, 24/7 engine/VPS, custom dashboard, advanced experimentation/revenue optimization, custom frontend, target artikel harian, threshold ranking baru, dan claim exactly-once. Lihat PRD section 7 dan Architecture section 13.

### Bergantung pada konfigurasi eksternal

WordPress test/public target, credentials, provider/source access, terms/rate limits, allowed source list, official policy evidence, quota/budget stops, analytics/Search Console/ad-report access, notification channel, and public hosting/domain readiness. Integrasi nyata tidak dimulai sampai masing-masing dependency tersedia dan disetujui.

### Memerlukan otorisasi operator

Pembuatan atau pengisian secret, penggunaan layanan berbiaya, perubahan limits, penggunaan lingkungan WordPress non-test, akses analytics/monetization, publikasi kontrol ke staging/live, deployment, dan keputusan untuk melanjutkan pekerjaan yang berstatus `HOLD` atau `UNRESOLVED`.

## 6. ARCHITECTURE AND DEPENDENCY OVERVIEW

### Komponen dan dependency internal

```text
MOD-001 Candidate Intake ─┐
MOD-002 Ranking          ├─> MOD-006 Job Coordinator ─> checkpoints / durable state
MOD-003 Research         ┤             │
MOD-004 Article Workspace├─> MOD-005 Quality & Repair ─> MOD-008 WordPress Adapter
                          │                                  │
MOD-007 Provider/Source adapters ─────────────────────────────┘
MOD-009 Reconciliation <───────────────────────────────────────
MOD-010 Audit/Usage/Reporting <── every material module
```

| Dependency | Harus tersedia sebelum | Alasan |
|---|---|---|
| Validated runtime/project scaffold | semua kode | Tidak ada entry point, test runner, atau configuration convention saat ini. |
| Durable state and data validation | jobs, pipeline, external adapter | `INV-001–014` membutuhkan identitas/status/checkpoint sebelum effect eksternal. |
| Job claim/attempt/checkpoint semantics | retry, schedule, recovery, publication | Mencegah duplicate concurrent work dan lost progress. |
| Candidate/research/article contracts | quality gate | Gate hanya dapat menilai versi artikel dan evidence yang stabil. |
| Quality `PASS` for current version | publication schedule/dispatch | `INV-008` dan RULE-033 melarang bypass. |
| Publication operation identity | external dispatch | `INV-004–005` dibutuhkan sebelum request berisiko. |
| Reconciliation capability | recovery setelah timeout | Tanpanya `UNKNOWN` harus menjadi blocker, bukan direct retry. |
| Safe audit/configuration | seluruh fase external | Secret redaction, cost, quota, dan diagnostics adalah control dasar. |

### Dependency eksternal

| Dependency | Kapan dibutuhkan | Status / fallback |
|---|---|---|
| WordPress test environment + least-privilege auth | PH-08 controlled integration | Belum diverifikasi; pakai mock untuk kontrak internal sampai tersedia. |
| Permitted discovery/research sources | PH-04–05 integration | Belum ditentukan; adapter dapat diuji dengan fixture tanpa menganggap akses live. |
| Provider/model credentials/capabilities | PH-05–06 live adapter | Belum diverifikasi; generation workflow bisa diuji dengan fake adapter. |
| Provider usage/cost data | PH-09 | Optional; gunakan `UNAVAILABLE` jika tidak disediakan. |
| Analytics/Search/ads access | PH-10 / Stage B | Tidak menghambat core pipeline; hanya menghambat measurement nyata. |
| Public hosting/domain | PH-12 readiness traffic stage | Tidak menghambat local/test E2E; menghambat klaim Stage B. |

## 7. OPEN DECISIONS AND ASSUMPTIONS

| ID | Problem / known options | Implementation impact | Information / validation needed | Recommendation | Must decide before |
|---|---|---|---|---|---|
| ADR-006; OPEN-S-001; OPEN-D-002 | Physical persistent store, transaction model, queue/scheduler, lock/lease, backup. Options are evaluated implementation choices, not pre-approved products. | Blocks durable jobs, concurrency control, recovery, and test setup. | Local feasibility, durable atomic state/unique constraints, backup/restore test, cost, project/runtime fit. | Choose smallest store capable of `INV-001–014`; document mapping before PH-02. | PH-02 |
| ADR-007; OPEN-S-003; OPEN-D-003 | WordPress auth/publication/query/reconciliation capability. | Blocks live adapter and external confirmation. | Test site, least-privilege credential method, create/read/search/status API behavior, correlation strategy. | Validate in isolated test environment; retain `UNRESOLVED` fallback. | PH-08 external test |
| OPEN-R-001; OPEN-A-004 | Permitted discovery/research sources and risk taxonomy. | Defines adapters, evidence standard, fixture scope. | Access/terms, source freshness, expected evidence, policy review. | Start fixtures plus a minimal approved source set; no broad scraping assumption. | PH-04/05 live integration |
| OPEN-R-002; OPEN-D-004 | Current official publication/monetization policies and review cadence. | Blocks policy-specific live release rules. | Official-source review with time/reference. | Implement policy framework/findings first; activate policy-specific controls only after verification. | Before non-test publication |
| OPEN-R-003; OPEN-D-005 | Provider capability, quota/budget stop values, notification destination. | Affects adapter config, safe stop, cost controls. | Provider terms/telemetry and operator-approved limits/channel. | Make limit optional/configurable; never invent default. | PH-09 live operation |
| OPEN-R-004; OPEN-A-005; OPEN-D-006 | Analytics/Search/ads data access and grain. | Blocks external measurement, not core pipeline. | Authorized access and real source schema/scope. | Implement record/import boundary; defer live importer. | PH-10 live integration |
| OPEN-A-001; OPEN-D-001 | Runtime language/framework and source layout. | Affects scaffolding/modules/tests only. | Repository baseline, available tooling, maintainability, test support. | Choose after PH-00 and preserve logical contract names. | PH-01 |
| OPEN-A-006 | Notification mechanism/owner. | Affects delivery, not event persistence. | Operator preference and available channel. | Keep notification adapter optional; structured event is mandatory. | PH-09 notification activation |

**Assumptions to validate, not treat as decisions:** a local environment can run a test project; future storage can enforce uniqueness/reference integrity; safe WordPress test access can be arranged; permitted source/model access exists; and public hosting/measurement access may later become available. Any false assumption blocks only its dependent phase and does not authorize weakening invariants.

## 8. PHASED IMPLEMENTATION ROADMAP

| Phase ID / name | Objective and ordering rationale | Prerequisites / concrete work | Contracts/rules | Mandatory test and acceptance / exit | Block/defer when |
|---|---|---|---|---|---|
| PH-00 — Baseline & decision resolution | Establish factual runtime/external baseline before code, because repo is empty and physical choices are open. | Inspect scaffold options; resolve/record runtime and persistence decision; obtain or explicitly defer external capabilities; define test-environment boundary. | ADR-006–007; OPEN-*; NFR-006–008 | Decision records, capability checklist, and no contradiction with baseline. Exit: PH-01/02 blockers classified. | Store/runtime cannot satisfy invariants or decisions lack required operator input. |
| PH-01 — Project and test foundation | Create only an approved minimal scaffold after decisions; every later phase needs repeatable tests/config validation. | Establish module boundaries, test runner, lint/type/validation convention, test fixtures, config interface, secret-redaction helper. Proposed paths only after runtime choice. | ADR-001; AP-001–003; NFR-006 | Configuration failure/redaction unit tests and empty pipeline harness. Exit: tests run locally and no secret fixture leaks. | Runtime/tooling unapproved or test harness cannot run. |
| PH-02 — Persistence and logical contracts | Implement entities/status/invariants before any workflow or external call. | Map ENTITY-001–010, validation, IDs, references, uniqueness, article/gate version linkage, audit/cost/metric records; migrations only after store choice/authorization. | ENTITY-001–010; INV-001–014; STATUS-001–006 | CRUD/validation/integrity/restart tests. Exit: invariant tests pass; backup/restore design/test plan accepted. | Store cannot enforce/recover required integrity. |
| PH-03 — Orchestration, queue, checkpoint, recovery | Jobs must be durable before content automation. | Implement `Pipeline Job` transitions, claim/lease semantics if relevant, `attempt_count` total 1–4, derived `retry_count` 0–3, checkpoint refs, deferred safe stop, restart scanning, event emission. | CONTRACT-005–009; STATUS-004; RULE-029–032, 037–045 | Unit+integration test claim/restart/safe stop/four-attempt bound, including restart. Exit: AC-003/AC-004 internal behavior passes. | Concurrency/transaction semantics unresolved. |
| PH-04 — Candidate discovery, normalization, ranking | Enables candidate intake while keeping ranking separate from publishability. | Implement discovery interface/fixture adapter, normalization, dedupe link/skip, opportunity input provenance, pure ranking, selection eligibility. | CONTRACT-001–002; RULE-001–006; INV-002 | Deterministic ranking/dedupe/eligibility tests. Exit: highest rank can be held and next eligible candidate selected. | Approved live source absent: fixture-only completion is allowed. |
| PH-05 — Research and evidence | Evidence must precede article/gate. | Implement approved-source adapter boundary, Research Record persistence, claim/evidence mapping, risk/currency/conflict/gap findings. | CONTRACT-003; RULE-007–010; QCR-001–002 | Evidence trace test, missing/conflicting evidence tests. Exit: unsupported material claim blocks downstream. | Approved sources/terms unresolved for live test; fixture coverage may proceed. |
| PH-06 — Article workspace and versions | Produces controlled article snapshots, not direct publication text. | Create Article/Version lifecycle, research refs, fingerprint, change summary/material-change invalidation; generation adapter boundary/fake provider. | CONTRACT-004; RULE-011–018; INV-003, INV-008 | Version/fingerprint/research-link tests; changed PASS version loses eligibility. Exit: draft/version path reproducible. | Provider unavailable: fake adapter tests allowed; no live claim. |
| PH-07 — Quality gate, repair, and HOLD | Enforce mandatory gate/bounded correction before queue. | Implement each required check, findings, decision reducer, repair job creation, recheck/new-version flow, four-attempt ceiling, hold reporting. | CONTRACT-005–006; RULE-019–032; INV-009–010 | Gate decision matrix + retry success/exhaustion tests. Exit: AC-002/AC-003 and no gate bypass. | Any mandatory check semantics not represented by data contract. |
| PH-08 — WordPress publication and reconciliation | Only after gate/current-version/job identity are proven. | Build test-target adapter, payload mapper, dispatch intent, request outcome, external lookup, reconciliation, conflict/unknown hold path. | CONTRACT-007–009; RULE-033–036; INV-004–005, INV-012 | Mock timeout/duplicate/conflict tests; controlled test-WP integration when available. Exit: AC-005/AC-006 behavior passes. | Test target/auth/query capability unavailable: no live dispatch. |
| PH-09 — Observability, security, quota and cost controls | Makes pipeline operable without adding a dashboard. | Structured event correlation, classified errors, secret redaction, provider usage/cost labels, configurable safe stop/defer, optional notification adapter. | ENTITY-008–009; RULE-040–045; NFR-004, NFR-006 | Redaction, quota-stop, error/audit correlation tests. Exit: operator can diagnose all critical transitions safely. | Operator has not approved limits/channel: implement config validation only, no invented values. |
| PH-10 — Analytics and business measurement | Measurement follows operational reliability and remains optional. | Implement scope/period/source/completeness record validation and importer adapter boundary; use fake data until authorized sources exist. | ENTITY-010; CONTRACT-010; INV-013 | Aggregate/actual-estimate/unavailable tests. Exit: no false per-article or revenue attribution. | Access/data grain absent: live importer deferred. |
| PH-11 — System integration and controlled E2E | Proves technical pipeline, not business success. | Combine fixtures/adapters and run E2E success, failure, recovery, queue, gate, publication/reconciliation scenarios. | FR-001–016; AC-001–006 | E2E matrix passes in mock; test-WP result recorded separately. Exit: core + mock E2E verified. | Any prior exit criterion missing. |
| PH-12 — Hardening and readiness assessment | Evaluate operational/public readiness without deploying by default. | Regression/recovery review, backup/restore test, configuration review, external-integration evidence, public-hosting/measurement readiness checklist. | NFR-001–008; AC-007–008; Architecture stage A/B | Completion assessment distinguishes core/mock/external/readiness. Exit: documented go/no-go and residual holds. | Public infrastructure, policy, or measurement prerequisites absent. |

## 9. IMPLEMENTATION TASK BREAKDOWN

Task IDs are local to this plan and do not replace baseline IDs.

| Task ID | Objective / input | Action → output | Dependency | Acceptance test / risk recovery |
|---|---|---|---|---|
| TASK-001 | Establish factual implementation baseline. Input: five docs/repo audit. | Record selected/deferred runtime, storage, external test capability in approved decision log. | PH-00 | Traceability review passes; unresolved item remains open, not silently selected. |
| TASK-002 | Resolve persistence suitability. Input: ADR-006 criteria. | Evaluate candidate implementation options against IDs, uniqueness, transactions, recovery, backup. | TASK-001 | Written mapping supports INV-001–014; otherwise block PH-02. |
| TASK-003 | Establish test/config convention. Input: approved runtime. | Create approved project/test/config structure and secret-safe fixture approach. | TASK-001 | Missing config/redaction tests runnable; no secret values in repository. |
| TASK-004 | Implement entity validation/identity. Input: schema entities. | Map all V1 entities/statuses/refs and validation. | TASK-002, TASK-003 | Invalid/dangling/duplicate-reference tests fail safely. |
| TASK-005 | Implement integrity and persistence behavior. | Add uniqueness/relationship/version/gate constraints and recovery-compatible writes. | TASK-004 | INV-001–014 priority tests pass; failed write cannot imply success. |
| TASK-006 | Implement job lifecycle. | Create/update/claim/defer/complete/hold job state/checkpoints. | TASK-005 | STATUS-004 legal transition and restart test pass. |
| TASK-007 | Implement bounded retry/safe stop. | Enforce `attempt_count` 1–4 and derived `retry_count` 0–3, deferral/limit controls, preserved queue. | TASK-006 | Attempt 4 is the third retry and holds unresolved job; attempt 5 is impossible, including after restart; quota stop retains work. |
| TASK-008 | Implement candidate intake/deduplication. | Normalize discovery context and candidate duplicate decision. | TASK-005 | Same candidate rediscovery produces recorded relation/decision. |
| TASK-009 | Implement ranking/selection. | Persist available opportunity context and rank/select eligible candidate. | TASK-008, TASK-006 | High-ranked held candidate cannot advance; next eligible path tested. |
| TASK-010 | Implement source/research boundary. | Create adapter interface and Research Record/evidence/gap persistence. | TASK-005 | Source failure/conflict/missing claim evidence is traceable. |
| TASK-011 | Implement claim evidence validation. | Map planned material claims to sufficient evidence/risk findings. | TASK-010 | Unsupported material claim prevents ready-for-generation/publish path. |
| TASK-012 | Implement article/version workspace. | Create stable Article + version snapshots, research refs, fingerprint, change metadata. | TASK-005, TASK-011 | New material version invalidates prior pass. |
| TASK-013 | Implement generation adapter boundary. | Validate model output and create draft version only after validation. | TASK-012 | Empty/truncated/off-topic fake output classified safely. |
| TASK-014 | Implement mandatory quality checks. | Build individual check evaluators/findings and final decision reducer. | TASK-011–013 | Any mandatory fail cannot result `PASS`. |
| TASK-015 | Implement repair/recheck/HOLD flow. | Create repair job/new version/recheck with previous findings/attempt history. | TASK-006, TASK-014 | Retry success and exhaustion/HOLD tests pass. |
| TASK-016 | Implement publication scheduling identity. | Create/validate single Publication Record/job from current pass. | TASK-006, TASK-014 | Stale/changing/duplicate schedule rejected or resolved safely. |
| TASK-017 | Implement WordPress dispatch adapter. | Map payload, pre-record intent, safe request outcome classification. | TASK-016, external test config | Request success alone does not mark confirmed. |
| TASK-018 | Implement reconciliation. | Query/correlate remote evidence and resolve/unresolve conflict. | TASK-017 | Timeout-after-send causes reconcile before re-dispatch. |
| TASK-019 | Implement structured audit/error/redaction. | Correlate events/errors and sanitize output. | TASK-005 onward | Event has relevant refs; secret-redaction tests pass. |
| TASK-020 | Implement usage/cost/safe stop control. | Record actual/estimated/unavailable usage and configured limits. | TASK-019 | Limit defers work; no fabricated numeric default. |
| TASK-021 | Implement measurement record/import boundary. | Validate period/scope/source/completeness, optional importer. | TASK-005, TASK-019 | Aggregate/unavailable data remains truthful. |
| TASK-022 | Execute internal regression/integration suite. | Run unit/integration/recovery scenarios per phases. | TASK-004–021 applicable | Results tied to task/AC; failing tests block dependent phase. |
| TASK-023 | Execute controlled E2E. | Run fixture/mock pipeline and safe test-WP scenario if authorized. | TASK-022, TASK-017–018 | AC-001–006 results distinguish mock from external integration. |
| TASK-024 | Assess completion/readiness. | Review residual blockers, backup/restore, config, policy, external/public readiness. | TASK-023 | Completion state classified, no production claim without evidence. |

## 10. PERSISTENCE AND DATA INTEGRITY PLAN

### Build order

1. Define physical mapping for `ENTITY-001`–`ENTITY-010` only after TASK-002 selects a store that can satisfy logical requirements.
2. Implement stable IDs, references, candidate/job dedupe key, article version number/fingerprint, publication operation key, timestamps, and status validators.
3. Implement write boundaries so status transition, result reference, attempt/error, and checkpoint are durably consistent or recoverably detectable.
4. Implement job claim/lease semantics only to the concurrency level enabled; single-worker operation still must prevent accidental duplicate active job execution.
5. Implement audit events as structured correlated records, not unstructured secret-bearing text.
6. Add backup/restore and interruption tests before dispatch to any real external system.

| Invariant to prove | Required evidence before dependent work |
|---|---|
| INV-001, INV-007 | Duplicate/dangling identity/reference write tests reject invalid state. |
| INV-002, INV-006 | Candidate/job repeat trigger does not create unexplained logical duplicate. |
| INV-003, INV-008 | Gate result and publication eligibility bind exact version; material change invalidates old pass. |
| INV-004–005, INV-012 | One publication intent remains traceable and unknown remote effects reach reconciliation. |
| INV-009–010 | Mandatory fail cannot pass; `attempt_count` includes the initial execution and cannot exceed 4, including after recovery. |
| INV-011 | Restart preserves checkpoint, attempts, and prior error/history. |
| INV-013 | Measurement preserves actual/estimated/unavailable and actual aggregation. |
| INV-014 | Logs/records do not expose credential fixtures or secret-like values. |

No database migration is planned in the current repository because no storage exists. Once a store is approved, migration/versioning work must be authorized and designed with schema evolution rules, not improvised in a feature phase.

## 11. CORE PIPELINE IMPLEMENTATION PLAN

| Transition | Input → persisted output/status | Failure handling | Condition for next step |
|---|---|---|---|
| Discovery | source context → ENTITY-001 `DISCOVERED`, event | invalid/missing context blocks; unavailable source defers only that work | valid identity/context and dedupe check |
| Normalize/dedupe | candidate → dedupe relation/`EVALUATED` or `SKIPPED` | uncertain similarity recorded, not silently merged | unique/linked candidate available |
| Ranking/eligibility | evaluated candidate/signals → ranking context; candidate may become `SELECTED` | missing signal is missing; rank cannot bypass eligibility/hold | selected candidate is eligible/status-valid |
| Research | selected candidate/planned claims → ENTITY-002 evidence/conflict/gap records | stale/unavailable/conflicting/insufficient evidence returns repair/hold path | evidence sufficient for intended risk/claims |
| Article/version | candidate + research refs → ENTITY-003/004 draft version | model/draft invalid output classified; prior version retained | valid current version with research refs |
| Quality | exact version/evidence → ENTITY-005 `PASS`/`RETRY`/`HOLD` | gate findings persist; mandatory fail cannot queue | current `PASS` only |
| Repair | retry result/findings → new/revised version plus attempt history | no remedy/permanent `attempt_count=4` → `HOLD`; `attempt_count=5` is forbidden | re-run applicable gate on new version |
| Queue | current pass → ENTITY-007 and publication job | stale pass/changed version/duplicate operation blocks queue | one dispatchable operation identity |
| Dispatch | operation/credentials → request state/outcome observation | auth/rejection/timeout classified; timeout may have remote effect | adequate result or reconciliation |
| Reconciliation | operation + remote observation → resolved/external state or unresolved hold | no blind resend on ambiguity | only resolved adequate evidence counts confirmed |
| Reporting | correlated records/external data → events/cost/measurement records | missing source stays unavailable; no attribution invention | report is available at real scope/period |

This is the only automatic path to publication. A job result, rank, quality score, generation output, HTTP success, or analytic absence never supplies an unauthorized shortcut.

## 12. RETRY, QUALITY GATE, AND RECOVERY PLAN

### Konvensi counter resmi

Untuk setiap unit kerja yang tunduk pada retry, `attempt_count` adalah **jumlah total eksekusi yang benar-benar sudah dimulai** dan memakai nomor 1-based: attempt 1 adalah percobaan awal; attempt 2, 3, dan 4 masing-masing retry pertama, kedua, dan ketiga. `attempt_count` maksimum 4. Bila implementasi menyimpan `retry_count` terpisah, nilainya dimulai dari 0 pada percobaan awal dan maksimum 3; untuk pekerjaan yang telah dieksekusi berlaku `attempt_count = retry_count + 1`. `retry_count` adalah nilai turunan/pendamping dan tidak boleh dipakai untuk mengizinkan eksekusi kelima.

Counter dan riwayat kegagalan harus dipersistenkan sebelum pekerjaan dinyatakan layak dijalankan lagi. Restart, re-claim, safe shutdown, atau perpindahan worker tidak boleh mengatur ulang salah satu counter. Fixture wajib menguji attempt 1–4, restart setelah setidaknya satu retry, dan penolakan sebelum attempt 5 dimulai.

| Property | Implementation plan | Proof |
|---|---|---|
| `PASS`, `RETRY`, `HOLD` | Implement a decision reducer over explicit check findings associated with one `article_version_id`. | Decision-table unit tests and persisted result inspection. |
| Mandatory gate | Execute source/claim, consistency, value/originality, headline/policy/risk, technical readiness checks; optional score cannot override. | Test each failed mandatory check → no queue. |
| Bounded retry | Store 1-based `attempt_count`/max=4 across initial+retry work; if retained, `retry_count` is 0–3 and cannot override total limit. | Fixture executes attempt 1, 2, 3, and 4 only; restart preserves counters; fifth execution is rejected and unresolved work is `HOLD`. |
| Version after repair | Repair retains previous result/finding then creates/marks a new version and re-runs applicable checks. | Old pass cannot authorize material new version. |
| Checkpoint/restart | Persist boundary outcome before next stage; restart loader finds runnable/deferred/unknown work. | Kill/restart after research, version, gate, queue, request-state test. |
| Interrupted job | Job uses legal `DEFERRED`/failure/hold transition and safe claim semantics. | Resume exactly one logical job; no lost checkpoint. |
| Unknown external result | `UNKNOWN` + `PENDING` reconciliation state is not success or retry permission. | Timeout-after-send test queries/reconciles before dispatch. |
| Duplicate prevention | Candidate/job dedupe and publication operation identity guard repeated triggers. | Repeated discovery/schedule/recovery test produces no duplicate post intent. |
| Safe shutdown | Stop taking new work at configured stop; persist currently known outcomes. | Queue remains recoverable and no job falsely marked complete. |

`HOLD` retains reason, stage, relevant IDs, findings, and required action. It is not a generic discard bucket. Operator authorization is required to reopen/override a hold path; this is a later action, not automatic recovery.

## 13. WORDPRESS INTEGRATION PLAN

### Preparation and dispatch sequence

1. Obtain an authorized test target and least-privilege secret reference; verify environment identity and read/query capability.
2. Validate a current `PASS` for the exact unchanged article version and create/find its single `Publication Record`/operation key.
3. Persist dispatch intent and correlation context according to selected durable semantics.
4. Build payload from the immutable/current version; do not silently substitute later content.
5. Dispatch through `MOD-008`; safely persist response, rejection, transport error, or unknown outcome.
6. Query WordPress separately via `MOD-009`; correlate by external ID or other validated evidence.
7. Mark confirmed only after sufficient external evidence; otherwise retain `PENDING`, `UNRESOLVED`, or `HOLD` and notify when action is needed.

HTTP/transport success is evidence only that a request received a response; it is not proof that the intended external article exists in the intended status. An internal `operation_key` correlates local work but does not create idempotency at WordPress. When a prior request may have had an effect, `UNKNOWN`, `PENDING`, or `UNRESOLVED` blocks both confirmation and a new dispatch until reconciliation establishes a safe next action.

| Evidence level | Permitted claim |
|---|---|
| Mock adapter | Internal mapping/error/retry behavior only; no WordPress integration claim. |
| Test/staging WordPress | Behavior against that target only, including controlled create/read/reconciliation. |
| Authorized live target | External integration evidence for that target; not authorization to publish arbitrary production content. |

Required tests: explicit rejection; response received without external confirmation; timeout/lost response after possible send; pre-existing matching article before retry; local persistence failure after remote success; reconciliation before any resend; insufficient remote query/correlation capability; local-versus-WordPress conflict; and stale article changed after pass. Production/live publication and deployment require a separate explicit authorization even if adapter tests pass.

## 14. SECURITY, CONFIGURATION, AND COST CONTROL

| Control | Plan / verification |
|---|---|
| Environment separation | Define explicit local/test/public target references after PH-00; test cannot resolve to public target accidentally. |
| Secret management | Store only secret/config references in entities/events; inject actual values through approved runtime mechanism; scan test failures/log fixtures for redaction. |
| Least privilege | Give provider/WordPress/measurement access only needed actions; validate using test credentials/targets where authorized. |
| Configuration validation | Fail affected operation pre-dispatch on missing/invalid persistence, provider, WP, timeout/retry, schedule, or stop config. |
| Timeout/rate limits | Adapter normalizes provider timeout/limit classifications; tests prove safe deferral and no account/limit-evasion logic. |
| Retry configuration | Validate governed work cannot set effective max above four; test initial+three retry boundary. |
| Cost/usage | Capture provider-reported use when available; label actual/estimated/unavailable. Do not hardcode prices, budgets, or quota values. |
| Safe stop | Configure operator-approved quota/cost/resource condition; stop/defer new work while preserving pending job state. |
| Log redaction | Centralize safe error/event serialization; fixtures include secret-like values and assert their absence. |

## 15. TEST STRATEGY

| Test type | Target tasks / external dependency | Required evidence |
|---|---|---|
| Unit | TASK-004–015, 019–021; no external dependency | validators, IDs, status transitions, ranking separation, evidence/gate logic, attempts, redaction, and record scope semantics. |
| Persistence integration | TASK-005–007; selected local store | reference/uniqueness, transaction/recoverable-write behavior, claims, checkpoints, restart, backup/restore where supported. |
| Adapter contract/mock | TASK-010, 013, 017–018, 021; fake providers/WP | timeout, malformed response, rate/config/auth error, request-state/reconciliation handling without live assertion. |
| Controlled external integration | TASK-017–018; authorized test WordPress and permitted provider/source only | target-specific authentication, payload/readback/correlation and source/provider behavior; record limitations. |
| Regression | TASK-022; all completed phases | rerun tests linked to invariant/contract after each phase or contract change. |
| Recovery/chaos-style controlled tests | TASK-006–007, 018, 023; local/test only | injected interruption at checkpoint/request boundary, restart, no duplicate external dispatch. |
| Controlled E2E | TASK-023; mock mandatory, test target conditional | AC-001–006 scenario result and audit chain. |
| Public/measurement observation | TASK-024; public host/data authorization | AC-007/008 readiness only; never simulate traffic/ad click. |

Every failing test blocks its direct dependent phase. Mock success is clearly labeled mock; live integration is not inferred. Tests must not send invalid traffic, induce ad clicks, or mutate production without explicit authorization.

## 16. END-TO-END ACCEPTANCE MATRIX

| Scenario | Kondisi awal / tindakan | Hasil aman yang diharapkan | Bukti pengujian | Penghalang retry atau konfirmasi |
|---|---|---|---|---|
| Success path | Valid fixture candidate/evidence/version; gate; controlled publication adapter | Satu jalur berkorelasi; `PASS` current version; external state final hanya resolved bila ada bukti independen | candidate→research→version→gate→job→publication/events; AC-001 | Tidak ada konfirmasi eksternal pada mock; test target diperlukan untuk claim integrasi. |
| Candidate fails eligibility | High-ranked candidate has recorded ineligibility/hold | Tidak masuk research/publication; next eligible candidate dapat dipilih | candidate status/reason dan selection event | Rank tidak mengizinkan retry/publishability. |
| Evidence inadequate | Material claim lacks traceable support | `RETRY` hanya dengan repair path; selain itu `HOLD`; no queue | Research Record/gate finding; RULE-007–010 | Evidence material tidak cukup memblokir gate `PASS` dan dispatch. |
| Quality gate failure | Current version fails any mandatory check | No `PASS`, scheduling, atau dispatch | Gate Result/check findings; AC-002 | Mandatory failure tidak dapat ditutup score/retry tanpa repair terdefinisi. |
| Retry succeeds | Repairable defect fixed in a new version | Recheck passes dalam total attempt 1–4 | linked gate results, 1-based `attempt_count`, `retry_count` jika ada | Attempt 4 adalah batas akhir; old version pass tidak berlaku untuk versi baru. |
| Retry exhausted | Same defect remains through `attempt_count=4` | Job/article `HOLD`; attempt 5 tidak dimulai | persisted attempt/history/hold event; AC-003 | Batas berlaku juga setelah restart/reclaim; tidak ada retry kelima. |
| Explicit HOLD | Permanent policy/evidence/integrity failure | Automatic progression stops dengan alasan/actionable finding | status, stage, findings, operator-action requirement | Hanya operator-authorized review dapat membuka kembali; tidak ada automatic retry. |
| Article changes after PASS | Modify material content of passed version | Prior pass/queue invalid; new version re-gated | version/fingerprint and INV-008 test | Stale pass memblokir schedule/dispatch/confirmation untuk versi baru. |
| WordPress rejects request | Dispatchable record dikirim; WP test/mock memberi rejection yang jelas | request `FAILED`, safe error persisted, tidak confirmed | request/response classification; remote absence/query when available | Retry hanya jika error classified recoverable **dan** bukti menunjukkan tidak ada prior external effect; otherwise reconcile/hold first. |
| Response received, external status unconfirmed | WP mengembalikan HTTP success/accepted tetapi post/status belum dapat diobservasi | `RESPONSE_RECORDED`, WP status tetap `UNKNOWN`, reconciliation `PENDING`; tidak confirmed | transport response plus separate query result/absence | HTTP success memblokir konfirmasi; dispatch ulang diblokir sampai reconciliation. |
| Same article exists before retry | Prior operation is unknown/pending; query sebelum retry menemukan post yang cocok | Attach observed external ID/status, reconcile to resolved bila bukti cukup; no duplicate create | one operation key, matching remote post, request-count/asserted no resend | Matching existing post memblokir retry dispatch dan dapat memblokir confirmation bila status/identity tidak cocok. |
| Remote publish succeeds, local recording fails | Dispatch may reach WP; failure/crash diinject setelah remote success sebelum local final record | Recovery queries remote state, preserves persistence-failure event, repairs/reconciles local state tanpa request baru | injected persistence-failure trace, remote post evidence, recovered Publication Record | Possible remote effect blocks blind retry; no confirmed state until evidence is saved and reconciliation resolves. |
| Timeout/lost response after possible send | Transport timeout/lost response is injected after request could reach WP | request `UNKNOWN`, reconciliation `PENDING`; neither failed nor confirmed by assumption | timeout trace, operation key, external query/reconcile result; AC-006 | `UNKNOWN` blocks confirmation and retry dispatch until reconciliation. |
| Reconciliation before resend | Runner attempts recovery of `UNKNOWN`/`PENDING` publication | It invokes reconciliation first; resend is allowed only after it proves no prior effect and policy permits | call/order trace shows query before second dispatch; remote request count | Lack of conclusive no-effect evidence blocks resend; unresolved result becomes hold/action. |
| Query/correlation inadequate | WP target cannot query or correlate a possible prior operation sufficiently | Record `UNRESOLVED`/`HOLD`, emit actionable event; no exactly-once claim | adapter capability failure plus Publication Record/reconciliation status | Inadequate evidence blocks both confirmation and retry dispatch. |
| Local/WordPress status conflict | Local request/result differs from observed WP identity/status | Preserve both observations, reconcile only with adequate evidence or remain `UNRESOLVED`/`HOLD` | discrepancy event, local record, external observation | Conflict blocks automatic confirmation, overwrite, and resend. |
| Restart mid-pipeline | Interrupt after each key checkpoint | Resume valid next transition; no lost/duplicated work | job/checkpoint/history; AC-004 | Persisted counter/status governs; agent narrative cannot reopen/reset work. |
| Recovery of stale job | Expired/interrupted claim/job | Safe reclaim/recovery only after logical ownership established | claim/lease/state tests | Active/unknown ownership blocks second runner. |
| External config missing | Missing WP/provider/measurement configuration | Affected operation blocks safely; unrelated local path valid | classified config error/no external dispatch | Missing config blocks retry/confirmation for affected adapter. |
| Secret redaction | Feed secret-like fixture into error path | logs/events/reports omit secret value | automated redaction assertion | Redaction failure blocks deployment/readiness. |
| Provider failure | fake timeout/rate/auth/malformed response | correct classification/defer/hold; respects terms | adapter contract tests | Retry needs classified recoverability and preserved counter. |
| Cost/rate control | configured test limit while jobs pending | safe stop/defer; work recoverable; values truthful | usage/cost/event/job records | Limit blocks new external work; it does not reset attempt state. |

## 17. DELIVERY AND RECOVERY STRATEGY

Implementation work must be saved in small, verifiable phase increments. Empat bukti berikut memiliki arti berbeda dan tidak boleh dipertukarkan:

- **Perubahan tersimpan di disk:** byte file aktual pada workspace telah ditulis dan dapat diinspeksi ulang. Ini adalah checkpoint minimum implementasi.
- **Bukti pengujian:** command, input/fixture, waktu, output lulus/gagal, serta lingkungan target yang benar-benar dijalankan. Ini membuktikan hasil test tertentu, bukan otomatis bahwa file sudah tersimpan atau integrasi lain valid.
- **Git working-tree state:** perbedaan file terhadap revision Git bila metadata Git memang tersedia. Pada root yang diaudit saat ini, status ini belum dapat diverifikasi karena metadata Git tidak ditemukan.
- **Git commit:** snapshot riwayat version control. Commit bukan syarat untuk checkpoint atau kelanjutan pekerjaan dan tetap dilarang tanpa otorisasi terpisah.

Titik pemulihan didasarkan pada inspeksi perubahan file yang benar-benar ada di disk, kontrak yang berlaku, dan bukti test yang dapat diulang—bukan laporan agen. Sebelum pindah fase, simpan/retensi: keputusan yang disetujui, task IDs selesai, mapping kontrak berubah, command/test yang dijalankan, hasil, known failures, dan bukti lingkungan eksternal.

| Interruption | Recovery behavior |
|---|---|
| Model quota/session approaches limit | Stop setelah perubahan fase/task telah tersimpan di disk dan test yang telah dijalankan dicatat; prioritaskan integritas sumber/test. Resume dari file aktual yang diinspeksi ulang, bukan dari commit atau narasi yang diasumsikan ada. |
| Hermes/session disconnects | Audit ulang file di disk, task state, dan test yang masih perlu dijalankan; jangan percaya status message yang tidak disertai bukti tersimpan. |
| Partial implementation | Mark incomplete task and affected dependents blocked; do not call later phase complete or bypass test. |
| Test fails | Preserve failure output/fixture; classify contract vs implementation vs external blocker; repair within phase then rerun relevant regression. |
| External dependency unavailable | Complete mock/contract work where valid; mark target-specific task blocked, not verified. |
| Change violates baseline | Stop dependent work, identify source conflict, restore alignment through approved design decision rather than silently changing contract. |

Git commit/push bukan bagian dari eksekusi plan ini kecuali ada otorisasi terpisah. Jika version control nanti tersedia, working-tree/commit adalah bukti tambahan dan bukan pengganti inspeksi file di disk atau test yang benar-benar dijalankan.

## 18. FINAL COMPLETION CRITERIA

| Completion state | Objective criteria | Explicitly not proven |
|---|---|---|
| Core implementation complete | PH-01–10 applicable tasks done; invariants/contract/unit/integration/recovery tests pass; no unresolved internal blocker prevents a safe local flow. | Live WordPress behavior, traffic, monetization approval, revenue. |
| E2E mock verified | PH-11 mock matrix success/failure/hold/restart/unknown scenarios pass with auditable records. | Real provider/source/WordPress integration. |
| External integration verified | Authorized test target demonstrates configured adapter/reconciliation behavior; evidence identifies exact target and limitations. | Production deployment, scale, search indexing, income. |
| Production readiness assessed | PH-12 checklist documents public hosting/secret/backup/recovery/policy/measurement/operational readiness, residual risk, go/no-go. | Guaranteed uptime, traffic, AdSense approval, or profit. |

A phase is complete only if its required tests and exit criteria are evidenced; completed coding alone is not a completion state.

## 19. IMPLEMENTATION RISKS AND MITIGATIONS

| Risk | Impact / detection | Prevention / recovery |
|---|---|---|
| Incorrect persistence/transaction design | Lost status, duplicate jobs/posts; invariant/restart test failure | Resolve ADR-006 first; prove writes/recovery/backup before external dispatch. |
| WordPress cannot support safe correlation/reconciliation | Unknown effect may cause duplicate/inability to confirm | Validate test API/query capability; retain `UNRESOLVED`/HOLD fallback; do not claim exactly once. |
| Provider/source unavailable, limited, or costly | Blocked research/generation, wasted budget | Adapter classification, safe deferral, optional limits/cost records, fixtures; no rate-limit evasion. |
| Unsupported/fabricated/stale claim | Editorial/policy harm; gate/evidence failure | Claim-to-source evidence, risk review, recheck/hold. |
| Gate bypass or stale passed version | Low-quality/changed content publishable | Enforce exact version link/current pass and integration tests. |
| Secret leakage | Security breach; redaction test/log review | Separate secret references, least privilege, centralized safe serialization. |
| Local laptop availability | Lost work/delayed engine | Durable checkpoints/deferred jobs; public site independently hosted for Stage B. |
| Scope/infrastructure creep | Cost/complexity harms validation | Keep PH scope bounded; treat future features as blocked/deferred. |
| Missing measurement access | Cannot assess traffic/economics | Preserve measurement contract; keep outcome unavailable and defer live importer. |
| Unverified policy assumption | Unsafe live publication decision | Verify current official policy/source/time before activating policy-specific release control. |

## 20. IMPLEMENTATION HANDOFF

**First phase:** PH-00, starting with TASK-001 and TASK-002. No feature coding should begin before the runtime/persistence decision is recorded and judged capable of satisfying `INV-001–014`.

**Prerequisites not met:** source/test scaffold, physical persistence choice, WordPress test target/auth/query capability, permitted sources/provider configuration, policy verification, approved quota/cost limits, notification destination, and measurement/public-hosting access.

**Decisions to handle first:** ADR-006 (state/queue/recovery implementation), OPEN-D-001 (runtime), then ADR-007 (WordPress test integration) before PH-08. Source/provider/policy decisions can block live adapters but not contract/fixture work.

**Early success criteria:** PH-01 yields a runnable test/config harness with redaction; PH-02 demonstrates entity/invariant persistence; PH-03 demonstrates restart/attempt/safe-stop behavior; PH-04 demonstrates ranking cannot bypass eligibility. These must be demonstrated before any WordPress dispatch.

**Information needed before an implementation prompt can be drafted:** approved runtime/project scaffold, storage/queue/backup choice, repository location if implementation moves elsewhere, permitted provider/source details and terms, WordPress test credentials/capabilities (provided through a secure approved channel), desired notification mechanism, quota/budget stop settings, and whether a controlled test publication is authorized. This document intentionally does not contain that implementation prompt.

### Final planning consistency check

- Repository status is reported from audit facts: only baseline documents exist; no existing implementation is claimed.
- Every roadmap phase and task respects pure ranking, mandatory gate, exact-version quality result, four-attempt ceiling, durable recovery, and non-blind WordPress reconciliation.
- Technology and external access remain open decisions; no hidden provider, endpoint, capacity, cost, or production deployment decision was added.
- Tests distinguish unit/mock/test-target/public evidence and do not claim traffic or monetization results.
- Scope remains V1 and this plan proposes no code, configuration, migration, deployment, publication, dependency, or source-document changes.
