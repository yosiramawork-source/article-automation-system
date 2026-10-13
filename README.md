# Mesin Artikel Otomatis V1

Implementasi End-to-End Modular Monolith untuk Mesin Artikel Otomatis V1 (Article Automation Engine V1) yang mengeksekusi pipeline konten dari topik kandidat hingga WordPress publication yang dikonfirmasi dan direkonsiliasi.

---

## 1. Arsitektur dan Keputusan Teknis (PH-00 & PH-01)

Sistem dibangun mengikuti spesifikasi baseline dokumen pada `document contex/`:
- **Arsitektur:** Modular Monolith (`ADR-001`), memisahkan modul-modul bisnis secara independen namun berada dalam satu deployable runtime lokal.
- **Runtime:** Node.js (v22+) dengan ECMAScript Modules (ESM).
- **Persistence:** SQLite transactional database via Node.js standard library `node:sqlite` (`DatabaseSync`).
  - Mengaktifkan `PRAGMA foreign_keys = ON;` untuk menjamin referential integrity (`INV-007`).
  - Mengaktifkan `PRAGMA journal_mode = WAL;` dan `PRAGMA synchronous = NORMAL;` untuk integritas transaksi lokal ACID dan durabilitas crash recovery (`INV-011`).
  - Strict database constraints untuk status enum (`STATUS-001` s/d `STATUS-006`) dan batasan percobaan (`attempt_count BETWEEN 1 AND 4`, `max_attempts = 4`).
- **Test Runner:** Node.js built-in test runner (`node:test` dan `node:assert`).
- **Dependencies Eksternal:** 0 (Zero external dependencies). Semua kemampuan (SQLite, Crypto, Assertions, Test Runner, File System) menggunakan Node.js core library yang teruji, tanpa risiko compile error atau dependency rot.

---

## 2. Struktur Proyek

```text
.
├── document contex/           # 6 Dokumen baseline asli (read-only, tidak diubah)
│   ├── prd.md
│   ├── rules.md
│   ├── schema.md
│   ├── architecture.md
│   ├── design.md
│   └── implementation_plan.md
├── package.json               # Manifest proyek dan test scripts
├── README.md                  # Dokumentasi panduan operasional
├── data/                      # Direktori database SQLite lokal
│   └── article_automation.db
├── src/
│   ├── config/                # Konfigurasi, validator, dan sanitasi rahasia
│   │   └── index.js
│   ├── core/                  # Konstanta domain, klasifikasi error, utilitas
│   │   ├── constants.js       # Status models, attempt rules, mandatory checks
│   │   ├── errors.js          # Taxonomi error (DomainError, ValidationError, dll)
│   │   └── utils.js           # ID generator, sha256 fingerprint, secret redaction
│   ├── storage/               # Layer database SQLite dan repositories
│   │   ├── schema.sql         # DDL tabel ENTITY-001 s/d ENTITY-010
│   │   ├── database.js        # SQLite manager, transaksi, backup/restore
│   │   └── repositories/      # Repositories per entitas
│   │       ├── candidateRepo.js
│   │       ├── researchRepo.js
│   │       ├── articleRepo.js
│   │       ├── gateRepo.js
│   │       ├── jobRepo.js
│   │       ├── publicationRepo.js
│   │       ├── eventRepo.js
│   │       ├── costRepo.js
│   │       └── measurementRepo.js
│   ├── modules/               # Modul logika bisnis
│   │   ├── candidateIntake/   # MOD-001: intake, normalisasi, deduplikasi
│   │   ├── ranking/           # MOD-002: pure ranking, deterministic selection
│   │   ├── research/          # MOD-003: research manager, claim-evidence trace
│   │   ├── articleWorkspace/  # MOD-004: article & version workspace, fingerprint
│   │   ├── qualityRepair/     # MOD-005: facade, evaluator, & 5 isolated mandatory checks
│   │   │   ├── index.js
│   │   │   ├── qualityGateEvaluator.js
│   │   │   └── checks/
│   │   ├── jobCoordinator/    # MOD-006: queue, claim, checkpoint, bounded retry, safe stop
│   │   ├── adapters/          # MOD-007 & MOD-008: source, generator, WP adapters
│   │   │   ├── sourceAdapter.js
│   │   │   ├── generatorAdapter.js
│   │   │   ├── discoveryAdapter.js
│   │   │   ├── wordpressAdapter.js # backward-compat re-export
│   │   │   └── wordpress/     # mock client & live REST client
│   │   │       ├── index.js
│   │   │       ├── mockWordPressClient.js
│   │   │       └── wordpressRestClient.js
│   │   ├── publication/       # MOD-008/009: scheduler, dispatcher, reconciler
│   │   │   ├── index.js
│   │   │   ├── publicationScheduler.js
│   │   │   ├── publicationDispatcher.js
│   │   │   └── publicationReconciler.js
│   │   ├── reconciliation/    # backward-compat re-export facade
│   │   ├── auditReporting/    # MOD-010: structured audit events, cost, reports
│   │   └── measurement/       # Boundary importer untuk analytics/revenue
│   ├── pipeline/
│   │   ├── runner.js          # Coordinator orchestration runner
│   │   ├── factory.js         # Dependency injection factory
│   │   └── stages/            # Focused pipeline stage executors
│   │       ├── candidateStage.js
│   │       ├── researchStage.js
│   │       ├── articleStage.js
│   │       ├── qualityStage.js
│   │       └── publicationStage.js
│   └── cli/
│       └── index.js           # CLI entry point untuk operator
└── tests/
    ├── unit/                  # Unit tests per modul & invariant
    │   ├── config.test.js
    │   ├── entities.test.js
    │   ├── ranking.test.js
    │   ├── research.test.js
    │   ├── articleVersion.test.js
    │   ├── qualityGate.test.js
    │   ├── wordpressAdapter.test.js
    │   ├── reconciliation.test.js
    │   ├── redaction.test.js
    │   ├── measurement.test.js
    │   └── liveAdaptersContract.test.js
    ├── integration/           # Integration tests
    │   ├── persistence.test.js
    │   ├── orchestration.test.js
    │   └── repairLoop.test.js
    └── e2e/                   # 22 Skenario E2E acceptance tests dipisah per concern
        ├── pipelineSuccess.test.js
        ├── qualityGateAndRetry.test.js
        ├── wordpressReconciliation.test.js
        ├── recovery.test.js
        └── operationalSafety.test.js
```

---

## 3. Cara Penggunaan oleh Operator

### 3.1 Menjalankan Seluruh Test Suite
```bash
# Menjalankan seluruh 71 tests (unit, integration, live contract, e2e)
npm test

# Menjalankan kategori tertentu
npm run test:unit
npm run test:integration
npm run test:e2e
```

### 3.2 Memeriksa Validasi Konfigurasi
```bash
node src/cli/index.js validate-config
```
Output menampilkan status konfigurasi aman dengan secret ter-redaksi (`[REDACTED]`).

### 3.3 Menjalankan Satu Pipeline Run Penuh
```bash
node src/cli/index.js run-pipeline "How to Choose a Home Air Quality Monitor" "Home Improvement"
```
Perintah ini mengeksekusi pipeline secara end-to-end:
1. Candidate Intake & Normalisasi (`how-to-choose-a-home-air-quality-monitor`)
2. Deduplikasi topik (mencegah duplikat kandidat yang identik)
3. Pure ranking & evaluasi demand/search intent
4. Pemilihan kandidat eligible tertinggi
5. Research & verifikasi bukti (claim-to-evidence mapping)
6. Pembuatan draft artikel & Article Version 1 dengan deterministic content fingerprint
7. Evaluasi 5 Quality Gate wajib (`PASS`/`RETRY`/`HOLD`)
8. Bounded repair loop jika ditemukan kekurangan yang dapat diperbaiki (maksimal 4 attempt total)
9. Penjadwalan publikasi WordPress dengan unique `operation_key`
10. Pengiriman request WordPress & pencatatan outcome
11. Rekonsiliasi independen ke WordPress untuk mengonfirmasi status publikasi final
12. Pencatatan audit trail, log ter-redaksi, dan tracking biaya operasional.

### 3.4 Memeriksa Status Job
```bash
node src/cli/index.js job-status
```
Menampilkan tabel seluruh job (tipe, status `PENDING`/`CLAIMED`/`RUNNING`/`SUCCEEDED`/`HOLD`, stage, counter attempt `X/4`, retry count, dedupe key).

### 3.5 Memeriksa Hasil Quality Gate
```bash
node src/cli/index.js gate-status <article_version_id>
```

### 3.6 Memeriksa Status Publikasi dan Rekonsiliasi
```bash
node src/cli/index.js publication-status
```
Menampilkan riwayat request WordPress, status request lokal (`RESPONSE_RECORDED`, `UNKNOWN`, `FAILED`), status WordPress yang diobservasi (`PUBLISHED`, `DRAFT`, dll), status rekonsiliasi (`RESOLVED`, `UNRESOLVED`), dan external post ID.

### 3.7 Memeriksa Laporan Operasional
```bash
node src/cli/index.js report
```
Menampilkan ringkasan statistik job, akumulasi biaya penggunaan model/API, dan 20 event log terbaru tanpa membocorkan kredensial rahasia.

### 3.8 Memulihkan Job yang Tertunda atau Terinterupsi Crash
```bash
node src/cli/index.js recover
```
Memulihkan job yang berstatus `DEFERRED` serta job yang terinterupsi/stale (status `CLAIMED`/`RUNNING` dengan worker lease kedaluwarsa pasca-crash) kembali ke antrean `PENDING` dengan mempertahankan `checkpoint_refs` dan counter `attempt_count` tanpa reset. Job berstatus `HOLD` tetap terkunci.

---

## 4. Invariant dan Aturan Integritas Terverifikasi

1. **INV-001 & INV-007 (Identitas Stabil & Integritas Referensial):** Setiap entitas memiliki ID stabil dengan foreign key database (`ON DELETE RESTRICT`). Tidak ada orphan record yang diizinkan.
2. **INV-002 (Deduplikasi):** Topik dinormalisasi menjadi dedupe key unik; kandidat ekuivalen ditandai `SKIPPED` dengan relasi tercatat dan tidak membuat duplikat.
3. **INV-003 & INV-008 (Versi & Validasi Mutlak):** Hasil Quality Gate terikat erat pada exact `article_version_id`. Jika artikel mengalami perubahan materiil, status kembali ke `READY_FOR_GATE` dan hasil `PASS` versi lama menjadi tidak berlaku.
4. **INV-004 & INV-005 (Operasi Publikasi & Idempotensi Lokal):** Publikasi memiliki `operation_key` unik. Idempotensi lokal dipertahankan tanpa berasumsi bahwa endpoint remote WordPress memiliki idempotensi bawaan.
5. **INV-009 (Mandatory Quality Gate):** Kegagalan pada salah satu dari 5 mandatory checks (`source_traceability`, `accuracy_consistency`, `value_originality`, `headline_policy_risk`, `technical_readiness`) **mustahil** menghasilkan `PASS`, berapa pun nilai skor agregat.
6. **INV-010 & RULE-029 (Bounded Retry):** 1 percobaan awal + maksimal 3 retry = 4 percobaan total (attempt 1 s/d 4). Percobaan ke-5 ditolak oleh aturan domain dan DDL database SQLite (`CHECK(attempt_count BETWEEN 1 AND 4)`). Pekerjaan yang belum berhasil setelah attempt 4 otomatis beralih ke `HOLD`. Counter persisten dan tidak pernah reset saat restart.
7. **INV-011 (Durable Recovery):** Setiap stage menyimpan checkpoint ke SQLite sebelum melanjutkan. Simulasi crash/interupsi membuktikan pekerjaan dapat dilanjutkan dari checkpoint valid tanpa mengulang seluruh proses.
8. **INV-012 & RULE-035 (Rekonsiliasi WordPress):** Keberhasilan transport HTTP 2xx tidak otomatis menyatakan artikel telah terbit. Kepastian publikasi hanya diperoleh setelah rekonsiliasi independen membuktikan keberadaan post di status yang diharapkan.
9. **RULE-036 (Larangan Blind Retry):** Pada kondisi timeout atau respon hilang (`request_status = UNKNOWN`), pengiriman ulang dilarang keras sebelum proses rekonsiliasi membuktikan kondisi eksternal sebenarnya.
10. **INV-014 (Redaksi Rahasia):** Passwords, API keys, dan Bearer tokens otomatis disanitasi menjadi `[REDACTED]` sebelum disimpan ke dalam event log atau ditampilkan di CLI.
