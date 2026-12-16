# Implementation Handoff — Restaurant SOP Compliance App

**Checkpoint date:** 2026-12-16
**Branch:** `development` at commit `d9b2e55`, plus uncommitted and untracked work (see §14)
**Purpose:** Continue this project in a fresh session without the earlier conversations.

This document describes what is in the working tree on the checkpoint date. It was written from the files and from commands run that day. It changes no code and no migrations.

### Read these first

| Order | File | What it is |
|---|---|---|
| 1 | This file | Current state and next step |
| 2 | [backend_architecture.md](backend_architecture.md) | **The governing backend specification (V3).** Approved decisions, open specifications, stage roadmap |
| 3 | [ARCHITECTURE.md](ARCHITECTURE.md) | Frontend architecture, business rules, decision log D1–D15 |
| 4 | [README.md](README.md) | Setup, demo accounts, commands (one stale line, see §16) |

> **An earlier chat session produced a different "v3" backend proposal in chat only** (opaque cookie sessions, per-organization emails, a D1–D7 roadmap). It was never saved and is **not** the specification. Where anything remembered from chat differs from `backend_architecture.md`, `backend_architecture.md` wins.

### Status legend

- ✅ **Implemented** — code exists and works as described
- 🟡 **Partial** — some layers exist (for example mock only, or schema without handlers)
- ⬜ **Not implemented** — no code

"Mock" always means browser-side simulation. Nothing in either frontend talks to the backend.

---

## 1. Application architecture and technology stack

Three independent npm projects in one git repository. There is no workspace tooling; run commands inside each folder.

```text
restaurant-sop/
├── owner-dashboard/   Next.js app: Owner, Admin, Supervisor   (mock data, port 3100)
├── worker-app/        Vite app: Worker                        (mock data, port 5180)
├── backend/           Fastify API foundation                  (no domain logic yet, port 3001)
├── ARCHITECTURE.md
├── backend_architecture.md
├── README.md
└── IMPLEMENTATION_HANDOFF.md
```

**Current data flow**

```text
owner-dashboard ──> in-memory mock store + localStorage command journal
worker-app      ──> its own mock data + localStorage
backend         ──> /health, /ready only

No connection exists between any two of the three.
```

**Target data flow** (specified, not built)

```text
worker-app ──────┐
                 ├──> Fastify REST /api/v1 ──> PostgreSQL
owner-dashboard ─┘            │
                              ├──> pg-boss (jobs, on PostgreSQL)
                              └──> MinIO (photo evidence)
```

| Layer | Technology | Status |
|---|---|---|
| Owner/Admin/Supervisor UI | Next.js 16.5, React 19.3, TypeScript 7, Tailwind v4, recharts, lucide-react | ✅ on mock data |
| Worker UI | Vite 8.4, React 19.3, React Router 8.5, TypeScript 7, Tailwind v4 | ✅ on mock data |
| Backend runtime | Node.js ≥ 22.18 (runs `.ts` directly), TypeScript 7, ESM | ✅ |
| HTTP | Fastify 5 | ✅ health routes only |
| Validation | Zod 4 | 🟡 env + auth contracts only |
| Database access | PostgreSQL via `pg` 8 + Drizzle ORM 0.45, drizzle-kit 0.31 | 🟡 auth schema only, never migrated on a real database |
| Logging | Pino 10 with redaction | ✅ |
| Tests | Vitest 5 (frontends), `node:test` (backend) | ✅ |
| JWT, Argon2id, cookie/CORS/rate-limit plugins | Specified | ⬜ no packages installed |
| pg-boss | Specified | ⬜ not installed |
| MinIO | Specified | ⬜ not installed |
| Redis, Kafka, microservices | **Not approved** | do not add |

Required backend layering (spec §3): **Route → Controller → Service → Repository → PostgreSQL**, as a modular monolith.

---

## 2. Frontend applications and their responsibilities

### `owner-dashboard/` — Owner, Admin, Supervisor

Layering: `app/` (routes) → `features/` (screens) → `hooks/` → `services/*` → `services/rules/*` (pure, state-injected business rules) → `services/server/orgStore.ts` (mock store). Writes go through commands in `services/server/commands.ts`.

`owner-dashboard/AGENTS.md` warns that this Next.js version has API differences; read it before writing Next.js code.

| Area | Status |
|---|---|
| Mock login, session, role guards, route layouts | 🟡 mock only |
| Owner: overview, outlets, Admin management, outlet ownership moves, read-only Supervisor pages | 🟡 mock only |
| Owner: reports, activity, CSV export, own profile | 🟡 mock only |
| Admin: overview, owned outlets, Worker and Supervisor management | 🟡 mock only |
| Admin: SOP library, drafts, versioning, outlet assignments | 🟡 mock only |
| Admin: unassigned pool, review reassignment | 🟡 mock only |
| Admin: reports, activity, CSV export, own profile | 🟡 mock only |
| Supervisor: overview, review queue, approve/reject with remarks, history, performance | 🟡 mock only |
| Supervisor: daily checklists, Workers list and Worker detail | 🟡 mock only |
| Supervisor: **Profile page** | ⬜ placeholder |
| Real API adapters | ⬜ |

### `worker-app/` — Worker

Routes: `/login`, `/`, `/tasks`, `/tasks/:taskId`, `/submissions`, `/profile`.

| Area | Status |
|---|---|
| Task list and details, rejected-task resubmission, history | 🟡 mock only |
| In-app camera capture (`getUserMedia`, no gallery fallback, 960 px JPEG q0.6) | ✅ capture works on device; photo is stored locally only |
| Offline queue and retry state machine (`features/sync/syncEngine.ts`) | 🟡 real client logic, **simulated uploader** |
| Local persistence | 🟡 `localStorage`, prefix `sop-worker:`; IndexedDB not implemented |
| GPS / geofence | 🟡 **simulated** values (`services/locationService.ts`) |
| Profile | 🟡 read-only, logout only |
| Daily tasks | 🟡 generated locally from a hardcoded template: **each Worker gets the whole checklist**, unlike the Dashboard model (see §16) |
| `clientSubmissionId`, real upload, server-fed tasks, token handling per spec | ⬜ |

---

## 3. Backend architecture and existing API routes

### Files that exist

| Path | Contents | Status |
|---|---|---|
| `backend/src/server.ts` | Entry point, graceful shutdown | ✅ |
| `backend/src/app.ts` | Fastify app factory; registers DB, error handler, health routes | ✅ |
| `backend/src/config/env.ts` | Zod-validated environment | ✅ |
| `backend/src/config/logger.ts` | Pino with sensitive-field redaction | ✅ |
| `backend/src/database/client.ts` | `pg` pool + Drizzle client | ✅ |
| `backend/src/database/schema.ts` | Auth tables + minimal `organizations` | ✅ definition only |
| `backend/src/database/migration-preflight*.ts` | Verifies roles, ownership and grants before `db:migrate` | ✅ unit-tested; real-PostgreSQL test never run here |
| `backend/src/middleware/error-handler.ts` | Error envelope; 400 for Zod/validation, `AppError` passthrough, masked 500 | ✅ |
| `backend/src/plugins/database.ts` | Decorates `app.db`, `app.dbPool` | ✅ |
| `backend/src/shared/errors/app-error.ts` | `AppError(status, code, message)` | ✅ |
| `backend/src/modules/health/health.routes.ts` | `/health`, `/ready` | ✅ |
| `backend/src/modules/auth/auth.schemas.ts` | Zod request/response contracts for auth | 🟡 schemas only, not wired to routes |
| `backend/src/modules/auth/auth.crypto.ts` | Opaque token generation, SHA-256 token hash, HMAC rate-limit digest | 🟡 helpers only, no callers in the app |
| `backend/src/modules/auth/auth.repository.ts` | `claimPasswordResetToken` (atomic single-use claim) | 🟡 one query, no callers in the app |

No controller or service files exist yet.

### API routes

| Route | Status | Behavior |
|---|---|---|
| `GET /health` | ✅ | `200 {"status":"ok"}`, no database access |
| `GET /ready` | ✅ | `200 {"status":"ready"}` after `SELECT 1`, else `503 DATABASE_UNAVAILABLE` |
| `POST /api/v1/auth/worker/login` | ⬜ | contract + Zod schema only |
| `POST /api/v1/auth/management/login` | ⬜ | contract + Zod schema only |
| `POST /api/v1/auth/refresh` | ⬜ | contract + Zod schema only |
| `POST /api/v1/auth/logout` | ⬜ | contract + Zod schema only |
| `GET /api/v1/auth/me` | ⬜ | contract + Zod schema only |
| `POST /api/v1/auth/password/change` | ⬜ | contract + Zod schema only |
| `POST /api/v1/auth/password/reset/request` | ⬜ | contract + Zod schema only |
| `POST /api/v1/auth/password/reset/complete` | ⬜ | contract + Zod schema only |
| `/api/v1/{organizations,outlets,workers,assignments,shifts,sops,tasks,submissions,evidence,sync,reviews,analytics}` | ⬜ | proposed route groups, **no contracts written** |

Error envelope: `{ "error": { "code": "...", "message": "..." }, "requestId": "..." }`.

---

## 4. PostgreSQL configuration and Drizzle migration strategy

### Environment variables (`backend/.env.example`; no `backend/.env` exists)

| Variable | Use |
|---|---|
| `DATABASE_URL` | Runtime connection, as `restaurant_sop_runtime`. Required to start the server |
| `MIGRATION_DATABASE_URL` | Migrations only, as `restaurant_sop_migrator`. Also required by `drizzle.config.ts` for `db:generate` |
| `TEST_DATABASE_URL` | Auth integration test, migrator role, local database named exactly `restaurant_sop_test` |
| `TEST_RUNTIME_DATABASE_URL` | Auth integration test, runtime role, same database |
| `TEST_PREFLIGHT_ADMIN_URL` + `TEST_PREFLIGHT_ISOLATED_CLUSTER=true` | Preflight integration test: local superuser on database `postgres` of a **disposable cluster**. Not listed in `.env.example` |
| `HOST`, `PORT`, `DATABASE_POOL_MAX`, `LOG_LEVEL`, `NODE_ENV` | Defaults: `127.0.0.1`, `3001`, `10`, `info`, `development` |

### Roles (`backend/drizzle/roles.sql`, run once per database by a superuser)

| Role | Login | Purpose |
|---|---|---|
| `restaurant_sop_app` | no | Holds DML grants |
| `restaurant_sop_runtime` | yes | API process; inherits only `restaurant_sop_app` |
| `restaurant_sop_migrator` | yes | Runs DDL; must not own the database or share memberships |

All three are `NOSUPERUSER NOBYPASSRLS`. Default privileges grant `SELECT, INSERT, UPDATE, DELETE` on **every future table** created by the migrator in `public` to `restaurant_sop_app`.

### Migration workflow

1. Create a dedicated database (owned by neither app role nor migrator).
2. As superuser, connected to it: run `backend/drizzle/roles.sql`; set role passwords out of band.
3. Edit `backend/src/database/schema.ts`, then `npm run db:generate`.
4. Review the generated SQL. Add triggers, grants and revokes by hand where needed.
5. `npm run db:migrate` — runs the role preflight, then drizzle-kit migrate, both on `MIGRATION_DATABASE_URL`.

Application startup never runs migrations.

**Important:** triggers, trigger functions, `ENABLE ALWAYS` and grants/revokes in `0000_tiny_warhawk.sql` are hand-written SQL. They are **not represented in the Drizzle schema or snapshot**. Preserve them; never regenerate `0000` from the schema.

### State

- One migration exists: `backend/drizzle/0000_tiny_warhawk.sql`.
- **It has not been applied to any environment, and its integration test has never been run in the sessions recorded here.** Treat it as unvalidated.
- On this machine, PostgreSQL 19 binaries are on PATH (`C:\Program Files\PostgreSQL\19\bin`); Docker is not installed. Whether a server is running or usable was not checked.

---

## 5. Existing database schemas and relationships

### Defined (in `schema.ts` and migration `0000`)

```mermaid
erDiagram
  organizations ||--o{ users : has
  users ||--o{ user_login_identifiers : "logs in with"
  users ||--o| password_credentials : "has"
  users ||--o{ auth_sessions : "has"
  users ||--o{ password_reset_tokens : "has"
  auth_sessions ||--o{ refresh_token_records : "token family"
  refresh_token_records |o--o{ refresh_token_records : "previous_token_id"
```

| Table | Key columns | Notable constraints |
|---|---|---|
| `organizations` | `id`, `created_at` | Minimal tenant anchor. No name, slug or status yet |
| `users` | `organization_id`, `display_name`, `role`, `status` | `UNIQUE (organization_id, id)` for tenant-aware FKs |
| `user_login_identifiers` | `type` (EMAIL, EMPLOYEE_ID), `normalized_identifier`, `verified_at` | **Globally unique** `normalized_identifier`; one per user per type; trimmed + lowercase check |
| `password_credentials` | `password_hash` | One per `(organization_id, user_id)` |
| `auth_sessions` | `client_type` (MANAGEMENT, WORKER), `refresh_family_id`, expiries, revocation | Expiry ceilings by client type; `absolute_expires_at` immutable (trigger) |
| `refresh_token_records` | `session_id`, `family_id`, `token_hash`, `consumed_at`, `revoked_at`, `previous_token_id` | One active token per family (partial unique index); same-tenant/session/family predecessor FK; update, delete and truncate guard triggers |
| `password_reset_tokens` | `token_hash`, `expires_at`, `consumed_at`, `revoked_at` | Unique hash; cannot be both consumed and revoked |
| `auth_rate_limit_buckets` | `type` (IP, IDENTIFIER), `key_digest`, `failure_count`, `delay_until` | Unique `(type, key_digest)`; not tenant-scoped |

Enums: `user_role`, `user_status`, `login_identifier_type`, `auth_client_type`, `rate_limit_bucket_type`. FKs are `ON DELETE RESTRICT`. **No RLS policies exist.**

### Not defined (conceptual only, spec §7)

`outlets`, `admin_outlet_assignments`, `workers`, `worker_outlet_assignments`, `supervisors`, `supervisor_outlet_assignments`, `shifts`, `worker_shifts`, `sop_templates`, `sop_template_versions`, `sop_tasks`, `generated_checklists`, `tasks`, `submissions`, `evidence_uploads`, `submission_evidence`, `reviews`, idempotency records, job metadata, activity log.

The business-domain ERD, indexes, constraints and deletion policies must be designed and reviewed **before** any domain migration is created (spec §7 and §16).

The frontend's mock data model, which the domain schema must be mapped from, is in `owner-dashboard/types/model.ts` and ARCHITECTURE.md §4.

---

## 6. Approved business rules

Sources: ARCHITECTURE.md §2, §5–§7, §13 (D1–D15) and backend_architecture.md §5, §6, §14. "Mock" = enforced in `owner-dashboard` rule modules and tests. **No business rule below is enforced by the backend yet.**

### Roles and scope

| Rule | Mock | Backend |
|---|---|---|
| Owner sees all outlets in their organization | ✅ | ⬜ |
| Admin sees and manages only outlets they currently own | ✅ | ⬜ |
| Supervisor sees only outlets they are currently assigned to | ✅ | ⬜ |
| Worker sees only their own tasks and submissions; cannot self-assign | ✅ | ⬜ |
| Owner does not manage SOP templates or day-to-day users | ✅ | ⬜ |
| Admins cannot approve or reject; Supervisors cannot claim from the pool (D9) | ✅ | ⬜ |
| Tenant isolation between organizations | ⬜ mock has one org | 🟡 auth tables only |

### Ownership and people

| Rule | Mock | Backend |
|---|---|---|
| At most one current Admin per outlet (details in §8) | ✅ | ⬜ |
| Admin who still owns outlets cannot be deactivated (D10) | ✅ | ⬜ |
| Admin may (de)activate a Supervisor only if all that Supervisor's current outlets are theirs (D15, `SHARED_SUPERVISOR`) | ✅ | ⬜ |
| Worker transfer only between outlets owned by the acting Admin; past records keep their outlet | ✅ | ⬜ |
| Worker outlet assignment history is preserved; offline completion of an existing task still syncs after a transfer | ⬜ mock overwrites `outletId` | ⬜ |

### SOPs and tasks

| Rule | Mock | Backend |
|---|---|---|
| Shared SOP library; only the creator edits/publishes/archives; delete only if never published (D13) | ✅ | ⬜ |
| Published versions are immutable; generated checklists snapshot their version (D7) | ✅ | ⬜ |
| An assignment pins one version; upgrades end today and start tomorrow; no backdating; no overlap for same SOP + outlet (D14) | ✅ | ⬜ |
| One checklist per outlet, per SOP assignment, per date; each task belongs to exactly one Worker (D7) | ✅ (seed-time generation only) | ⬜ |
| Generation crew: `generationCrew = onShift \|\| crew` (on-shift Workers, or the whole crew if none are on shift), sorted by `employee_number` then `worker_id` | 🟡 fallback matches `data/org/history.ts:310-311` | ⬜ |
| Task generation is idempotent | n/a | ⬜ |
| Outlet IANA timezone decides service dates, deadlines, overdue and reporting; store UTC | ⬜ mock uses browser-local time | ⬜ |

### Submissions, evidence, review

| Rule | Mock | Backend |
|---|---|---|
| Only the assigned Worker may submit; photo required where the task says so | ✅ | ⬜ |
| Submissions and evidence are append-only; resubmission only after a rejection, as a new attempt (D12) | ✅ | ⬜ |
| Persistent client-generated UUID per logical submission; unique on `(organization_id, worker_id, key)`; same key + changed payload = conflict | 🟡 key only, no fingerprint; Worker app has no key | ⬜ |
| Fingerprint = SHA-256 over JCS-canonical submission incl. task identity and original evidence hash | ⬜ | ⬜ |
| `PENDING_SYNC` is device-local; `AWAITING_REVIEW` exists only after the server commits receipt; analytics count only server-received records | ⬜ mock still seeds "awaiting sync" rows | ⬜ |
| `captured_at`, `received_at`, `reviewed_at` kept separately; clock anomalies are flagged, not auto-rejected | 🟡 | ⬜ |
| Image validation: JPEG/PNG/WebP, size, magic bytes, decode, dimensions, pixel cap; no SVG; preserve original bytes | ⬜ | ⬜ |
| Server derives storage keys; upload preflight; `evidence_uploads` registry with leases and atomic claim-before-delete cleanup | ⬜ | ⬜ |
| Reject requires a reason; remarks max 500 characters | ✅ | ⬜ |
| AI photo relevance is deferred | — | — |

### Metrics (single source today: `owner-dashboard/utils/compliance.ts`)

- **Due** = deadline passed, plus tasks already approved on time.
- **On time** = the approved submission's `capturedAt` ≤ deadline. Review time never affects it.
- **Compliance** = approved on time ÷ due × 100; N/A when nothing is due.
- **Overdue** is a flag, not a status (D6).
- Risk bands: On track ≥ 85, Needs attention ≥ 65, Critical < 65.
- Overdue pending review: more than 120 minutes since the current assignment started (D5).

---

## 7. Approved security decisions

From backend_architecture.md §4.1, §6, §10 and §14. Do not change these without explicit approval.

| Decision | Status |
|---|---|
| All authorization enforced server-side on every request, against current records | ⬜ |
| Organization, user, role and outlet scope never taken from the client as proof of authority | 🟡 login schemas are `.strict()`; no handlers |
| Separate runtime and migration database roles; runtime has no DDL | 🟡 SQL + preflight written, not applied |
| Parameterized SQL / safe ORM use | ✅ for the little SQL that exists |
| Refresh-token history protected by `ENABLE ALWAYS` triggers | 🟡 in migration, not applied or validated |
| Only hashes stored for refresh and reset tokens; only HMAC digests for rate-limit subjects | 🟡 schema + helpers |
| Argon2id passwords (`m=19456 KiB, t=2, p=1`), 12-character minimum, compromised-password check | ⬜ (minimum is in the Zod schema) |
| Generic failures for invalid credentials and inactive accounts | ⬜ |
| Rate limiting by IP and identifier, progressive delay, `429`, no permanent lockout, no Redis | ⬜ |
| CSRF protection for cookie-authenticated routes; explicit CORS origins, never `*` with credentials | 🟡 header contract only |
| Never log passwords or tokens | 🟡 logger redaction exists and is tested |
| RLS to be **evaluated** as defense in depth, only after pool-safety and tenant-context tests; never a substitute for application authorization | ⬜ |
| Evidence access authorized against organization, task and submission; no client-chosen object paths | ⬜ |

---

## 8. Admin-to-outlet exclusivity

**Rules**

1. An outlet has **at most one** current Admin and may have none. An Admin may own many outlets.
2. Only the **Owner** assigns, moves or releases outlets.
3. A reassignment is a **move**: close the open record (`REASSIGNED`) and open the new one in one atomic step. A release closes it with `RELEASED` and opens nothing.
4. Access follows the open record only. The previous Admin loses access on their next request.
5. History stays with the outlet. The new Admin sees it in full.
6. An Admin who still owns outlets cannot be deactivated.
7. Concurrent moves: the request carries `expectedHolders`; if an outlet changed hands meanwhile, the whole request fails with `STALE_OWNERSHIP` and writes nothing.

**Status**

- ✅ Mock: `owner-dashboard/services/rules/outletOwnership.ts` (`assignOutletsToAdmin`, `releaseOutlet`, `setAdminStatus`, `assertOwnershipInvariant`), covered by `tests/outletOwnership.test.ts`.
- ⬜ Backend: no table, constraint or endpoint. The backend must enforce it in PostgreSQL (for example a partial unique index on open rows or an exclusion constraint) as well as in the service.

---

## 9. Automatic round-robin Supervisor assignment

**Algorithm as implemented in the mock** (`owner-dashboard/services/rules/reviewRotation.ts`)

1. Triggered when a submission **reaches the server** (`uploadedAt`), not at capture: `assignOnUpload`, line 83.
2. Eligible = active Supervisors whose link to the outlet covers that instant, ordered by link `since`, then Supervisor id, de-duplicated: `eligibleSupervisors`, line 35.
3. Next = the one after the outlet's `lastAssignedSupervisorId`, wrapping. If the pointer is empty or points at someone no longer eligible, start from the first: `nextReviewer`, line 48.
4. **No eligible Supervisor** → open an assignment with `supervisorId: null`, reason `NO_ACTIVE_SUPERVISOR` (outlet pool). The pointer does not move.
5. Each outlet has its own independent pointer.
6. A resubmission goes through the rotation again, not back to the rejecting Supervisor.
7. Admin reassignment (`reassignReviews`, line 105) is all-or-nothing, checks the expected current assignee (`STALE_ASSIGNMENT`), targets an eligible Supervisor of that outlet or the pool, and does not move the pointer.
8. Deactivating a Supervisor or removing them from an outlet returns their open items to the pool (`returnPendingToPool`, line 149). Nothing reassigns automatically afterwards.
9. Only the Supervisor on the current open assignment can decide (`decideReview`, line 165).

**Invariants:** exactly one open assignment per undecided submission; a decision's reviewer equals the Supervisor on the assignment open at decision time (`assertReviewInvariants`, line 210).

**Status**

- ✅ Mock, covered by `tests/reviewRotation.test.ts` and `tests/submissions.test.ts`.
- ⬜ Backend (stage D8). It must be concurrency-safe: lock the outlet's rotation row in the same transaction as the assignment insert, handle the zero-Supervisor case before any modulo, serialize against Supervisor deactivation/removal, and be tested with parallel submissions on real PostgreSQL.

---

## 10. Authentication and session-management decisions

Approved (backend_architecture.md §4.1 and §14 items 21–33).

| Topic | Decision |
|---|---|
| Identity | One canonical user per person, exactly one organization per user for now |
| Login identifiers | Globally unique after trim + lowercase, across organizations and across email/Employee ID |
| Worker login | Employee ID **or** email, plus password |
| Owner/Admin/Supervisor login | Email plus password |
| Access token | EdDSA/Ed25519 JWT, **10 minutes**, claims `sub sid iss aud iat exp jti`; no authoritative outlet permissions in the token |
| Refresh token | Opaque, 32 random bytes base64url, stored as lowercase hex SHA-256; rotated on every refresh in a transaction; reuse revokes the token family |
| Per-request checks | Validate token **and** server-side session, account status, organization and current scope |
| Management session | 12 h idle, 7 d absolute |
| Worker session | 7 d idle, 30 d absolute |
| Browser storage | Access token in memory; refresh token in a `Secure`, `HttpOnly` cookie; **no auth tokens in `localStorage`** |
| Future React Native | Refresh credential in Keychain/Keystore |
| Frontend connection | Both frontends connect directly to Fastify initially; same-site deployment preferred |
| Logout | Revokes the current session |
| Deactivation / successful password reset | Revokes all active sessions |
| Password reset | Single-use hashed token to a verified email; claim + password update + revocation in one transaction |
| Offline | A queued Worker outbox survives session expiry; the Worker reauthenticates before it syncs |
| MFA | Deferred |

**Still unspecified** (spec §15; resolve before the code that needs them): signing-key storage and rotation; issuer and audience values; cookie name/domain/path/`SameSite`; CSRF token mechanism; production CORS origins; trusted-proxy settings; rate-limit thresholds, delay schedule and HMAC key provisioning; maximum password length; compromised-password check method; reset-token lifetime; email delivery; what counts as activity for idle expiry.

**Status:** 🟡 tables, migration file, Zod contracts and crypto helpers. ⬜ every handler, JWT code, hashing, cookies, CSRF, CORS and rate-limit enforcement.

---

## 11. Offline functionality and IndexedDB requirements

### Implemented today (worker-app)

- Submission state machine `LOCAL → QUEUED → UPLOADING → SYNCED` with serial flush and backoff (3 s up to 60 s): `src/features/sync/syncEngine.ts` (no React/DOM code).
- Items interrupted while `UPLOADING` return to `QUEUED` on reload.
- Data is kept per Worker in `localStorage` (`sop-worker:checklists:<workerId>`), photos as data URLs.
- "Simulate offline" toggle: `src/features/sync/connectivity.ts`.
- Uploads are fake: `src/services/uploadService.ts` waits and fails 5% at random. Nothing is sent.

### Required, not implemented

1. **IndexedDB storage** for tasks, the outbox and photo blobs. There is no IndexedDB code in either app. `src/services/storage.ts` (`KeyValueStorage`) is the existing seam. Include migration of already-queued `localStorage` items.
2. A persistent client-generated UUID (`clientSubmissionId`) on every logical submission, reused on every retry. Retries must resend the same bytes.
3. Real upload through the server-controlled preflight flow (spec §5, blocker 2).
4. Outbox survives session expiry; sync pauses until reauthentication.
5. Outbox survives an outlet transfer (**currently broken**, see §16 issue 1).
6. Error classification: the current engine retries every failure forever; conflicts and permanent refusals need a visible, non-retrying state.
7. Auth credentials stored separately from offline data.
8. The `PENDING_SYNC` (device) vs `AWAITING_REVIEW` (server) distinction. Today the mock sets review status to pending locally on a simulated success.

---

## 12. Existing mock data and incomplete integrations

### Mock data

| Location | Contents |
|---|---|
| `owner-dashboard/data/` | 20 outlets, Admins, Supervisors, 300 Workers, SOPs with versions, 60 days of deterministic history replayed through the real rule functions |
| `owner-dashboard/data/org/demoAccounts.ts` | Dashboard demo sign-ins |
| `owner-dashboard` localStorage `sop-dash:v2:*` | Command journal, anchor and mock session. Clear site data for `localhost:3100` to reset |
| `worker-app/src/data/` | Demo Workers (`EMP-1001`, `EMP-1063`, `EMP-1127`; see README for the demo password), outlets, hardcoded checklist templates |

### Incomplete integrations

| Integration | State |
|---|---|
| Either frontend → backend | ⬜ no API calls at all |
| worker-app → owner-dashboard | ⬜ a Worker submission never appears in a review queue |
| Admin changes → worker-app | ⬜ SOP edits, assignments and transfers do not reach the Worker app |
| Legacy v1 compliance functions | 🟡 `computeStats` / `deriveTaskStatus` (older definition) are still used by `features/workers/*`, `services/outletService.ts`, `services/workerService.ts` alongside the v2 metrics |
| `frequency: 'WEEKLY'` on SOP assignments | 🟡 stored and displayed, ignored when deciding which days apply (`services/rules/sopVersioning.ts:113-121`) |
| Live task generation | ⬜ tasks exist only because the seed created today and the previous 59 days |

---

## 13. Implementation phases and dependencies

> **Note on "four phases":** no four-phase implementation plan exists in this repository. The backend roadmap in `backend_architecture.md` §11 has **eleven stages, D1–D11**, reproduced below. (ARCHITECTURE.md §14 separately lists the older *frontend* phases 2–8.) If a four-phase plan is wanted, it has to be defined and approved first.

| Stage | Scope | Depends on | Status |
|---|---|---|---|
| **D1** | Backend foundation and authentication | — | 🟡 **In progress.** Done: Fastify, env, logging, health, auth schema, migration file, auth contracts, crypto helpers. Not done: validating/applying the migration, all auth handlers and tests for them |
| **D2** | Organization, outlet and Worker management (incl. exclusive Admin ownership) | D1; reviewed domain ERD | ⬜ |
| **D3** | Worker assignment history and shifts | D2 | ⬜ |
| **D4** | SOP templates and versioning | D2 | ⬜ |
| **D5** | Task generation and assignment (adds pg-boss) | D3, D4 | ⬜ |
| **D6** | Submissions and evidence storage (adds MinIO) | D5 | ⬜ |
| **D7** | Offline sync and idempotency (Worker app integration, IndexedDB) | D6 | ⬜ |
| **D8** | Supervisor review (round-robin, decisions) | D7 | ⬜ |
| **D9** | Dashboards and analytics | D8 | ⬜ |
| **D10** | Evidence orphan cleanup | D6 registry; scheduled after D9 | ⬜ |
| **D11** | AI photo relevance | Deferred, optional | ⬜ |

Working protocol (spec §16): one stage at a time, no domain tables before the schema plan is reviewed, tests with every stage, report at the end of each stage, **stop and wait for explicit approval before the next stage.** Existing frontends are adapted, not rewritten.

---

## 14. Existing modifications to the repository

### Committed on `development` (newest first)

| Commit | Description | Pushed? |
|---|---|---|
| `d9b2e55` | docs: finalize authentication architecture | No |
| `288826b` | docs: establish V3 backend architecture specification | No |
| `7522a79` | Implement Stage C owner and admin features | Yes |
| `9da0356` | Document Stage C implementation and verification | Yes |
| `68e414d` | feat: implement supervisor workflows and worker app features | Yes |
| `b27a788` | Initial commit: Restaurant SOP compliance application | Yes |

`development` is 2 commits ahead of `origin/development`. Remote: `origin` on GitHub.

### Not committed at the checkpoint

| Path | State |
|---|---|
| `backend/` (entire folder: source, tests, migration, lockfile) | **Untracked. Exists only on this machine.** |
| `backend_architecture.md` | Modified (+85 / −29): auth contracts, D1 status, schema notes |
| `README.md` | Modified (+54 / −6): backend setup and status |
| `ARCHITECTURE.md` | Modified (+3 / −3): backend status paragraphs |
| `IMPLEMENTATION_HANDOFF.md` | New: this file, the only file written by the handoff task |

`node_modules/`, `dist/`, `.next/` and `.env*` (except `.env.example`) are gitignored.

---

## 15. Tests executed and actual results

All run on 2026-12-16 against the working tree described above, on Windows 11, Node v26.15.0.

| Project | Command | Result |
|---|---|---|
| `backend` | `npm run typecheck` | ✅ pass |
| `backend` | `npm test` | ✅ 22 tests: **20 passed, 0 failed, 2 skipped** |
| `backend` | `npm run build` | ✅ pass |
| `owner-dashboard` | `npm run typecheck` | ✅ pass |
| `owner-dashboard` | `npm test` | ✅ **14 files, 180/180 tests passed** |
| `owner-dashboard` | `npm run build` | ✅ pass (Next.js production build) |
| `worker-app` | `npm run typecheck` | ✅ pass |
| `worker-app` | `npm test` | ✅ **2 files, 9/9 tests passed** |
| `worker-app` | `npm run build` | ✅ pass (`tsc -b && vite build`) |

**The 2 skipped backend tests** need a real PostgreSQL and were not run:

1. `tests/auth-schema.integration.test.ts` — applies the migration in a temporary schema and checks tenant FKs, runtime privileges, token-history triggers and expiry constraints. Skips without `TEST_DATABASE_URL`.
2. `tests/migration-preflight.postgres.test.ts` — checks the role preflight against real misconfigurations. Skips without `TEST_PREFLIGHT_ADMIN_URL`.

**Not run at this checkpoint:** any migration, the backend server against a database, browser/end-to-end testing, camera testing on a phone, load or concurrency testing. A green `npm test` says nothing about the SQL in migration `0000`.

---

## 16. Outstanding issues and known risks

### Fix or decide soon

1. **Worker app can delete queued offline work after an outlet transfer.** `worker-app/src/services/checklistService.ts:202` filters saved checklists to the Worker's *current* outlet, and line 206 persists the filtered list back to storage. Unsynced submissions for the old outlet would be erased on the next load. This contradicts approved rules (spec §4.4, §9). Found by reading the code; no regression test exists and it is **not fixed**. Must be fixed no later than D7.
2. **`backend/` is untracked and two commits are unpushed.** A disk problem or a `git clean` would lose the whole backend.
3. **The auth migration has never been validated on PostgreSQL** (see §15).

### Specification gaps and mismatches to resolve at the relevant stage

4. **Generation-crew wording is ambiguous.** Spec §4.7 says "either on shift or included in the crew", which reads like a union. The expression `onShift || crew` and the mock code mean a *fallback*. Confirm and write it precisely before D5. The exact rule for distributing tasks across the sorted crew is also not specified (the mock uses a hashed rotation including a days-ago term that cannot be reused for live generation).
5. **Daily task model differs between the two frontends.** Dashboard: each task instance belongs to one Worker. Worker app: every Worker gets the full template. The Dashboard model is authoritative; the Worker app must switch to server-assigned tasks at integration.
6. **Image handling tension.** Spec requires preserving original bytes unmodified, while the Worker app re-encodes captures to 960 px JPEG q0.6. Define what "original" means before D6.
7. **Metrics will shift when server-backed:** browser-local dates → outlet timezone; "awaiting sync" rows disappear server-side; legacy v1 compliance screens use a different formula.
8. **SOP status naming / `WEEKLY` frequency:** the mock uses `INACTIVE` for archived templates, and `WEEKLY` has no effect on scheduling. Both need an explicit decision in the domain ERD.

### Technical risks in the existing backend foundation

9. **Default privileges give the runtime role `DELETE` and `UPDATE` on every future table.** Append-only tables (submissions, evidence, reviews, activity log) will need explicit revokes and/or triggers in their migrations.
10. **Hand-written SQL in migration `0000` is invisible to drizzle-kit.** Later generated migrations must be reviewed so they do not assume or drop it.
11. **`users` has no `UNIQUE (organization_id, id, role)`** and `role` is not database-immutable, so role-aware foreign keys for domain tables (for example "this FK must point at an ADMIN") need extra design.
12. **The error handler maps everything that is not `AppError`, Zod or a validation error to 500.** By reading the code, Fastify client errors such as malformed JSON are likely to return 500 instead of 400. Not tested; check when adding the first body-accepting route. It also logs unhandled errors without the error object, which will make debugging hard.
13. **pg-boss with a restricted runtime role** needs a plan for who creates its schema (D5).
14. **RLS is not enabled.** Tenant isolation for domain data will initially depend on tenant-scoped queries and composite FKs. If RLS is adopted, note that a transaction-local tenant setting guards against application bugs, not against a compromised runtime role that can set it itself.

### Documentation

15. `README.md` says "There is currently no backend project directory." under *Repository structure*. That line is stale. It was left as is because this task only creates the handoff file.

---

## Recommended next implementation step

**Finish validating D1's database layer: run the two skipped PostgreSQL integration tests against a disposable local cluster, and fix whatever they expose. Write no auth endpoints yet.**

Why this first: every auth handler depends on migration `0000`, its triggers and its grants, and none of it has ever executed here. It is also an explicit precondition in `backend_architecture.md` §7 and §15.

Before starting, commit the checkpoint (`backend/`, the three modified docs and this file) on `development`, with the owner's go-ahead, so there is a known state to return to.

Then:

1. Create a throwaway PostgreSQL cluster **outside the repository** with `initdb` (PostgreSQL 19 binaries are on PATH), on a non-default port, listening on `127.0.0.1` only. Do not touch any existing cluster or database.
2. Run `tests/migration-preflight.postgres.test.ts` with `TEST_PREFLIGHT_ADMIN_URL` pointing at that cluster's `postgres` database and `TEST_PREFLIGHT_ISOLATED_CLUSTER=true`.
3. Create the database `restaurant_sop_test` (owned by the cluster superuser), run `drizzle/roles.sql` in it, and give the migrator and runtime roles local test passwords.
4. Run `tests/auth-schema.integration.test.ts` with `TEST_DATABASE_URL` (migrator) and `TEST_RUNTIME_DATABASE_URL` (runtime).
5. Also run `npm run db:migrate` against a second empty disposable database, because the integration test executes the SQL directly and does not exercise the drizzle-kit path.
6. Fix only defects these runs reveal, then re-run `npm run typecheck`, `npm test` and `npm run build`.
7. Stop, report the results and tear down the throwaway cluster.

**Done when:** both integration tests pass with 0 skipped, `npm run db:migrate` succeeds on a fresh database, and no domain tables or endpoints have been added.

**The step after that** (separate approval): resolve the auth items left open in §10 that login needs, then implement D1's auth endpoints, starting with `POST /api/v1/auth/management/login` and `GET /api/v1/auth/me`.

### Prompt for the fresh session

```text
Read IMPLEMENTATION_HANDOFF.md, then backend_architecture.md. Carry out only the
"Recommended next implementation step": validate the D1 auth migration on a
disposable local PostgreSQL cluster. Do not implement endpoints or domain tables.
Stop and report when done.
```
