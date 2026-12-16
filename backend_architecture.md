# Restaurant SOP Compliance App — V3 Backend Architecture

**Status:** Consolidated V3 architecture proposal; pending final review. The D1 backend foundation is implemented. The authentication and session decisions in §4.1 have been approved.
**Scope:** Backend implementation, Stage D onward
**Architecture principle:** Preserve the existing Stage A–C frontend work and business rules. Introduce the backend incrementally, with no unnecessary frontend redesign.

> This document describes the target backend behavior. The repository includes Stage 1 authentication and an initial D2 organization/outlet slice. Migrations `0000`–`0002` have been applied to the existing local `restaurant_sop` database; no deployment database was examined. Current domain tables cover outlets, role profiles and outlet assignment history. The authenticated outlet API is implemented, but the management frontends are not integrated and SOP/task/submission/evidence/review APIs remain unimplemented.
>
> **Decision status**
> - **Approved/finalized decisions:** the authentication and session design in §4.1, the six major blocker solutions (§5), eight technical blocker solutions (§6), and decisions that must not be silently changed (§14).
> - **Proposed implementation details:** modular-monolith modules, conceptual entities, route groups, roadmap and integration approach. Route groups are not endpoint contracts. pg-boss and MinIO have not been added to the D1 foundation.
> - **Pending technical specification:** the items in §15 must be clarified and reviewed before the corresponding implementation begins.

---

## 1. Purpose and system overview

The Restaurant SOP Compliance App digitizes daily restaurant operations across multiple outlets.

It replaces paper-based SOP checklists and WhatsApp-based reporting with a system in which:

- Workers receive and complete assigned SOP tasks.
- Workers can capture photo evidence and work offline.
- Supervisors review submissions and approve or reject them.
- Admins manage outlets, workers, SOP templates, shifts and assignments.
- Owners monitor compliance across the organization.
- All business data is stored centrally and securely.

The backend must become the single source of truth for authentication, tenant isolation, assignments, tasks, submissions, evidence and reviews.

### Existing frontend applications

These remain separate:

| Application | Technology | Primary users |
|---|---|---|
| `worker-app` | React, Vite, TypeScript, Tailwind | Workers |
| `owner-dashboard` | Next.js App Router, TypeScript, Tailwind | Owner, Admin, Supervisor |

Do not create separate Admin or Supervisor frontend applications. Their workflows remain inside `owner-dashboard`.

The Worker app must remain modular and mobile-first, with future React Native conversion in mind.

---

## 2. Proposed V3 backend technology stack

The consolidated proposal retains the previously discussed modular-monolith stack.

| Layer | Technology | Responsibility |
|---|---|---|
| Backend runtime | Node.js + TypeScript | Backend execution |
| HTTP framework | Fastify | API routing and request handling |
| Validation | Zod | Environment configuration and input validation |
| Database | PostgreSQL | Persistent application data |
| ORM | Drizzle ORM | Typed database access and migrations |
| Background jobs | pg-boss | Asynchronous jobs using PostgreSQL |
| Object storage | MinIO | Photo and evidence storage |
| API style | REST | Communication with both frontends |

### Why a modular monolith?

The backend will be one deployable application with clearly separated modules.

It will not be split into microservices at this stage.

This gives us:
- Clear separation of responsibilities.
- Simpler deployment and debugging.
- Easier database transactions.
- Less infrastructure complexity.
- Room to extract services later if actual scale requires it.

**Important:** Do not independently replace these technologies or introduce Redis, Kafka, separate microservices or another database without an explicit architecture review. Redis is not approved; if rate-limit coordination is needed across API instances, use PostgreSQL-backed coordination.

---

## 3. High-level architecture

```text
                  WORKER APP
               React + Vite
                     |
                     |
                     v
              REST API (Fastify)
                     ^
                     |
                     |
             OWNER DASHBOARD
                 Next.js
                     |
                     v
       +-----------------------------+
       |       BACKEND MODULES       |
       |                             |
       |  Authentication             |
       |  Organization Management    |
       |  Outlet Management          |
       |  Worker Management          |
       |  Assignments                |
       |  SOP Management             |
       |  Shift Management           |
       |  Task Generation            |
       |  Submissions                |
       |  Evidence Management        |
       |  Offline Synchronization    |
       |  Supervisor Review          |
       |  Analytics                  |
       +-----------------------------+
                     |
                     v
              PostgreSQL
                     |
              +------+------+
              |             |
              v             v
           pg-boss        MinIO
         Background     Photo Evidence
            Jobs
```

### Backend request architecture

Every API request should follow this separation:

**Route → Controller → Service → Repository/Database → PostgreSQL**

Responsibilities:

- **Route:** HTTP method, URL, authentication and validation registration.
- **Controller:** Extracts request information and constructs the HTTP response.
- **Service:** Implements business rules and coordinates operations.
- **Repository:** Performs database queries and persistence.
- **Database:** Stores authoritative application data.

Evidence storage has a separate storage service responsible for object upload, retrieval and deletion. Database transactions and object-storage operations must be coordinated through explicit workflows rather than assumed to be one atomic transaction.

---

## 4. Core backend modules

### 4.1 Authentication and authorization

The authentication and session decisions below are approved. Authentication remains one backend system for all four roles; the two frontends retain separate authentication adapters and screens.

#### Identity and organization context

- Maintain one canonical user identity per person, with a server-owned role and account status.
- Initially, each user belongs to exactly one organization. Multi-organization membership is deferred.
- Resolve organization context from the authenticated user's stored organization relationship. Do not accept client-supplied organization, user or role values as proof of identity or authorization.
- Login identifiers are globally unique after trimming whitespace and lowercasing. Uniqueness spans organizations and identifier types (email and Employee ID), so a login identifier resolves to one canonical user.

#### Login

- Worker login uses Employee ID or email plus password.
- Owner, Admin and Supervisor login uses email plus password.
- The backend, not the client, determines the user's role and active status.
- Invalid credentials and inactive accounts receive generic authentication failures; responses must not reveal whether an account exists or is inactive.
- Do not allow a client to select a role. Each frontend may enforce its expected role for navigation, but the backend authorizes from the canonical user record.

#### Access tokens

Use EdDSA/Ed25519 signed JWT access tokens with a **10-minute expiry**. Required claims:

| Claim | Meaning |
|---|---|
| `sub` | Canonical user ID |
| `sid` | Server-side session ID |
| `iss` | Issuer |
| `aud` | Intended API audience |
| `iat` | Issued-at time |
| `exp` | Expiry time |
| `jti` | Unique token ID |

Outlet permissions must not be authoritative token claims. Each request must validate the token and session, then check the user's current account status, organization and permissions against server-side records. Do not rely on stale role or outlet scope embedded in a token.

#### Refresh tokens and sessions

- Generate cryptographically random, opaque refresh tokens and store only their hashes in PostgreSQL.
- Generate 32 random bytes and encode as unpadded base64url. Store the lowercase hexadecimal SHA-256 digest only.
- Rotate the refresh token on every successful refresh.
- Detect reuse of a rotated token and revoke the affected token family.
- Perform rotation transactionally. A refresh-token family belongs to one per-device session.
- Link each rotated token record to its predecessor within the same organization, user, session and family. Retain the full chain through the session's absolute expiry so replay can be detected; cleanup must not remove a predecessor while descendants remain.
- The initial migration installs PostgreSQL triggers that freeze refresh-token identity, lineage and digest columns; make consumed/revoked transitions irreversible; reject token-history deletion before session absolute expiry; and reject `TRUNCATE` while any protected history remains. Session absolute expiry is immutable after creation. Expired chains may be deleted leaf-first, as required by the predecessor foreign key.
- These guards are enabled ALWAYS, including in replication-role sessions. The runtime connects as `restaurant_sop_runtime`, inherits DML-only grants from `restaurant_sop_app`, and must not own tables, have DDL/trigger/`TRUNCATE` privileges, or be able to assume `restaurant_sop_migrator`. Use `MIGRATION_DATABASE_URL` only for migrations; provision the roles with [roles.sql](backend/drizzle/roles.sql). Keep migration-owner credentials separate from runtime secrets.
- Maintain separate sessions per device.
- Enforce these approved expiry limits:

| Client | Idle expiry | Absolute expiry |
|---|---:|---:|
| Management browser | 12 hours | 7 days |
| Worker app | 7 days | 30 days |

- Logout revokes the current server-side session.
- Pending Worker submissions survive session expiry. The Worker must reauthenticate before synchronizing them; expiry must not delete the local outbox.

#### Frontend credential handling

- Keep separate authentication adapters for `worker-app` and `owner-dashboard`, both using the shared Fastify backend.
- In browser clients, keep access tokens in memory and use `Secure`, `HttpOnly` cookies for refresh tokens. Authentication tokens must not be stored in `localStorage`.
- Keep offline task and outbox storage separate from authentication credentials.
- Protect cookie-authenticated operations with CSRF defenses. Use explicit CORS origins; do not combine credentialed CORS with a wildcard origin. Prefer same-site deployment where feasible.
- Connect the frontends directly to Fastify initially.
- For a future React Native Worker app, store refresh credentials in OS-backed Keychain/Keystore storage and keep access tokens in memory.

#### Password management

- Hash passwords with Argon2id; never store or log plaintext passwords.
- Initial Argon2id parameters are `m=19456 KiB, t=2, p=1`. Keep them configurable and benchmark on the target deployment before release.
- Require at least 12 characters, allow long passphrases and a generous maximum length, do not require arbitrary periodic password changes, and check passwords against commonly compromised passwords.
- Password changes require verification of the current password.
- Password reset uses a single-use, cryptographically random, short-lived token delivered to a verified email address. Store only its hash.
- Generate reset tokens using the same 32-byte base64url format and store only their lowercase hexadecimal SHA-256 digests. Claim a reset token with one conditional database update that succeeds only while it is unconsumed, unrevoked and unexpired; perform that claim, password update and session revocation in one transaction.
- Revoke all active sessions after a successful password reset.
- Mandatory MFA is deferred; the architecture should remain extensible to it.

The exact maximum password length, compromised-password checking method, reset-token lifetime and email delivery configuration remain technical specifications in §15.

#### Authorization and tenant isolation

- Enforce authorization on every server request. Hiding frontend pages or buttons is not security.
- Owner access is limited to all outlets in their organization.
- Admin access is limited to outlets currently and exclusively assigned to that Admin. No outlet may have overlapping active Admin assignments.
- Supervisor access is limited to outlets currently assigned to that Supervisor.
- Worker access is limited to their own tasks and submissions.
- Preserve Worker assignment history: existing tasks from a previous outlet remain eligible for legitimate offline synchronization after a transfer; new tasks follow the current assignment.
- Never trust client-supplied user IDs, roles or outlet IDs to establish authority. Derive the authenticated user and organization from the validated session, and validate every requested resource against current server-side scope.
- Preserve the other V3 authorization invariants, including server-controlled Worker assignment, per-outlet Supervisor review assignment, and the existing Admin/Owner permissions.

#### Rate limiting and security events

- Rate-limit by source IP and normalized account identifier.
- Store only lowercase hexadecimal HMAC-SHA-256 digests of the normalized identifier or source IP in rate-limit buckets; never store the raw subjects. The HMAC key must contain at least 32 bytes and be supplied by deployment configuration or a secret manager.
- Use progressive delays rather than permanent account lockouts. Return generic authentication failures and HTTP `429` when rate limited.
- Account deactivation immediately revokes all active sessions.
- Never log passwords, access or refresh tokens, reset secrets or other authentication secrets.
- If multiple API instances require shared rate-limit coordination, use PostgreSQL-backed state. Do not add Redis.

#### Authentication tests

Cover valid and invalid login for each role and identifier type; inactive-account denial and generic errors; current-role and current-scope authorization; cross-organization and cross-outlet attempts; password change and reset; reset-triggered session revocation; session expiry and logout; refresh rotation, replay detection and family revocation; separate device sessions; rate limiting and `429`; CSRF/CORS configuration; and offline Worker submissions surviving expiry and requiring reauthentication before synchronization.

#### Authentication API contract layer

The following paths and JSON shapes are the authentication API contract baseline, implemented as Zod schemas in [auth.schemas.ts](backend/src/modules/auth/auth.schemas.ts). The corresponding authentication route handlers and behavior are implemented in the backend.

| Method and path | Request | Success response | Authentication and cookie behavior |
|---|---|---|---|
| `POST /api/v1/auth/worker/login` | `{ "identifier": "EMP-1001 or email", "password": "..." }` | `200`, the access-token response below | No client-supplied role or organization. Sets the opaque refresh token as a cookie; access token is returned in JSON. |
| `POST /api/v1/auth/management/login` | `{ "email": "owner@example.com", "password": "..." }` | `200`, the access-token response below | Owner, Admin and Supervisor only, determined from the stored user. Sets the refresh cookie; access token is returned in JSON. |
| `POST /api/v1/auth/refresh` | No JSON body | `200`, the access-token response below | Requires refresh cookie and CSRF header; rotates the cookie/token transactionally. |
| `POST /api/v1/auth/logout` | No JSON body | `200`, `{ "success": true }` | Requires refresh cookie and CSRF header; revokes the associated current session and clears the cookie. |
| `GET /api/v1/auth/me` | No JSON body | `200`, current-user/session response below | Requires `Authorization: Bearer <access-token>`. |
| `POST /api/v1/auth/password/change` | `{ "currentPassword": "...", "newPassword": "..." }` | `200`, `{ "success": true }` | Requires bearer access token and current-password verification. |
| `POST /api/v1/auth/password/reset/request` | `{ "email": "owner@example.com" }` | `202`, `{ "accepted": true }` | Public; response does not disclose whether the account exists or is eligible. |
| `POST /api/v1/auth/password/reset/complete` | `{ "token": "...", "newPassword": "..." }` | `200`, `{ "success": true }` | Public; consumes a single-use token and revokes all active sessions after success. |

The login and refresh JSON success response is:

```json
{
  "accessToken": "<signed JWT>",
  "tokenType": "Bearer",
  "expiresIn": 600,
  "user": {
    "id": "<user UUID>",
    "displayName": "<display name>",
    "role": "OWNER | ADMIN | SUPERVISOR | WORKER"
  },
  "session": {
    "id": "<session UUID>",
    "clientType": "MANAGEMENT | WORKER",
    "idleExpiresAt": "<ISO 8601 timestamp>",
    "absoluteExpiresAt": "<ISO 8601 timestamp>"
  }
}
```

`GET /api/v1/auth/me` returns the `user` and `session` objects without an access token. Login identifiers are trimmed and lowercased before lookup. Login passwords are not trimmed. New-password request schemas enforce the approved 12-character minimum and preserve passphrase whitespace; an upper length limit remains unresolved and is not silently imposed here.

Authentication errors use the existing envelope `{ "error": { "code": "...", "message": "..." }, "requestId": "..." }`. Invalid credentials and inactive accounts return the same `401` code/message. Rate limiting returns `429`; request validation returns `400`. Cookie-authenticated operations require a CSRF header (contract name: `X-CSRF-Token`) and origin validation. Do not return refresh tokens in JSON or persist access tokens in browser storage.

Refresh cookies must be `Secure` and `HttpOnly`. Cookie name, domain, path, `SameSite` value, production CORS allowlist, and the CSRF token mechanism remain deployment/security configuration decisions. Credentialed CORS must use explicit origins, never `*`; same-site deployment is preferred where feasible. These values are intentionally not configured in this contract-only phase.

### 4.2 Organization management

Responsibilities:
- Create and manage organizations.
- Maintain organization-level settings.
- Associate outlets, employees and users with the correct organization.
- Enforce tenant isolation.

Every relevant business record must have an appropriate organization relationship.

### 4.3 Outlet management

Responsibilities:
- Create, update and manage outlets.
- Store outlet details.
- Store the outlet's IANA timezone.
- Manage outlet-specific configurations.

**Business rule:** An outlet can belong to only one Admin. An Admin may manage multiple outlets. Two Admins must never have overlapping outlet assignments.

The backend must enforce this rule, not just the UI.

### 4.4 Worker management and outlet assignment history

Responsibilities:
- Create and manage workers.
- Assign workers to outlets.
- Maintain historical assignment records.
- Track active and inactive assignments.
- Support legitimate offline work after an outlet transfer.

Do not overwrite a worker's assignment in a way that destroys history.

If a worker transfers from Outlet A to Outlet B:
- Existing Outlet A tasks remain valid.
- No new Outlet A tasks should be generated for that worker after the transfer takes effect.
- Legitimate offline completion of an existing Outlet A task must still synchronize against the original task and assignment history.

Workers cannot assign themselves to outlets. Assignment remains Admin/server-controlled.

### 4.5 SOP template management

Responsibilities:
- Create SOP templates.
- Organize Start of Day and End of Day checklists.
- Add, edit and deactivate tasks.
- Configure photo requirements.
- Configure task instructions and deadlines.
- Maintain template versions.

**Historical snapshot rule:** When a checklist is generated, it must preserve the SOP version and task content used at that time.

Editing a reusable SOP template affects future generated checklists. It must not silently change already-generated historical checklists.

### 4.6 Shift management

Responsibilities:
- Define shifts.
- Associate workers with shifts.
- Define relevant shift timing.
- Support task-generation rules based on shift eligibility.

### 4.7 Task generation and assignment

Responsibilities:
- Generate daily tasks from SOP templates.
- Associate tasks with the correct outlet, worker and shift.
- Preserve the original SOP snapshot.
- Avoid duplicate task generation.
- Respect worker assignment history.
- Use outlet-local service dates and timezone rules.

Task generation must be idempotent: rerunning the same generation operation must not create duplicate logical tasks.

**Off-shift generation rule:**

```text
generationCrew = onShift || crew
```

The eligible generation crew consists of workers who are either on shift or included in the crew.

For deterministic processing, sort by:

1. `employee_number`
2. `worker_id`

### 4.8 Submission management

Responsibilities:
- Receive task submissions.
- Validate submission ownership and task eligibility.
- Persist submission metadata.
- Track submission status.
- Enforce idempotency.
- Maintain submission history.

A submission must reference the original task and the worker who performed it.

### 4.9 Evidence management

Responsibilities:
- Secure photo upload.
- Image validation.
- Server-generated storage keys.
- Evidence metadata.
- Evidence-to-submission association.
- Evidence retrieval authorization.
- Orphan evidence cleanup.

The client must never decide arbitrary object-storage paths.

### 4.10 Offline synchronization

Responsibilities:
- Receive submissions created while offline.
- Process the local outbox.
- Preserve client-generated submission identities.
- Prevent duplicate submissions.
- Handle retry and conflict scenarios.
- Distinguish device-local work from server-received work.

The Worker app's existing offline outbox and command-journal/recovery behavior must be preserved. Backend integration should use minimal adapters rather than replacing working frontend logic without justification.

### 4.11 Supervisor review

Responsibilities:
- Fetch submissions awaiting review.
- Assign submissions to eligible Supervisors.
- Approve or reject submissions.
- Store review timestamps and reasons.
- Preserve review history.

**Review assignment rule:** Automatic round-robin per outlet among active Supervisors assigned to that outlet.

The assignment operation must be concurrency-safe so that simultaneous submissions do not produce incorrect reviewer allocation.

### 4.12 Dashboards and analytics

Responsibilities:
- Organization-level compliance.
- Outlet-level compliance.
- Worker progress.
- Task completion.
- Rejections.
- Overdue tasks.
- Submission and review trends.

Analytics must use server-received records, not unsubmitted local device data.

### 4.13 Background jobs

Use pg-boss for appropriate asynchronous operations, including:
- Task generation.
- Evidence cleanup.
- Other operations that do not need to block an HTTP request.

Jobs must be safe to retry and must not create duplicate business records.

---

# 5. The six major blockers – finalized solutions

## Major blocker 1: Offline metrics and PENDING_SYNC/AWAITING_REVIEW distinction

### Problem

A worker may complete a task while offline. The device knows about the submission, but the server does not.

If the dashboard counts that submission as received or awaiting review before synchronization, the metrics become misleading.

### Final decision

Use separate meanings for device-local and server-side states.

```text
Worker completes task offline
          |
          v
Device stores submission
          |
          v
PENDING_SYNC
          |
          | Internet available
          v
Server receives and commits submission
          |
          v
AWAITING_REVIEW
          |
          v
Supervisor review
```

- `PENDING_SYNC` is a local device state.
- `AWAITING_REVIEW` is a server-side state.
- The server must never report a submission it has not received.
- Dashboard metrics must not count device-only submissions as server-received work.

## Major blocker 2: Evidence upload preflight and authorization race

### Problem

A task or outlet assignment may change between authorization and submission. Allowing the client to choose a storage path also creates a security risk.

### Final decision

Use a server-controlled upload workflow:

1. Authenticate the user.
2. Perform server-side preflight.
3. Fetch and validate the task and outlet relationship.
4. Derive the storage key on the server.
5. Authorize and perform the upload.
6. Begin a database transaction.
7. Lock and revalidate the relevant records.
8. Commit the submission and evidence association transactionally.
9. If the operation cannot complete, retain a recoverable upload record for cleanup.

The client must not control the final object-storage key.

## Major blocker 3: Orphan evidence cleanup race

### Problem

A cleanup job could delete an image while another request is trying to attach that image to a valid submission.

### Final decision

Introduce a PostgreSQL `evidence_uploads` registry with lifecycle states and leases.

Required behavior:
- Register uploaded evidence.
- Track whether it is unattached or attached.
- Allow cleanup to claim an eligible orphan atomically.
- Prevent attachment after the cleanup claim.
- Never sweep attached evidence.
- Retry failed deletion.
- Fail closed when cleanup cannot safely establish eligibility.

The cleanup process must use atomic claim-before-delete semantics.

## Major blocker 4: AI photo relevance

### Problem

A photograph may be valid but unrelated to the SOP task.

### Final decision

AI photo relevance is deferred.

It is not a dependency for backend launch or the core workflow. The architecture should leave room for later integration, without adding an AI service to the initial backend implementation.

## Major blocker 5: Photo authenticity and capture

### Problem

A worker might submit an old or unrelated image instead of capturing current evidence.

### Final decision

The Worker app should support:
- In-app camera capture.
- Immediate retake or submission.
- Secure offline image storage.
- SHA-256 evidence hashing.
- Capture timestamps.
- Server receipt timestamps.
- GPS coordinates and accuracy metadata when available.

Metadata is a risk signal, not proof of authenticity.

Do not claim that timestamps, GPS or hashes alone prove a photograph was captured at the claimed location or time.

## Major blocker 6: Off-shift task generation

### Problem

Task generation may incorrectly exclude workers who are part of the eligible crew but are not currently marked on shift.

### Final decision

Use:

```text
generationCrew = onShift || crew
```

Apply deterministic sorting by `employee_number`, then `worker_id`.

Do not change this business rule independently during implementation.

---

# 6. The eight technical blockers – finalized solutions

## Technical blocker 1: Submission fingerprinting and canonical JSON

Use JSON Canonicalization Scheme (JCS) to normalize the logical submission metadata before hashing.

Calculate SHA-256 over the canonical submission representation, including:
- Task/submission identity.
- Relevant submission metadata.
- Original evidence hash.

Exclude volatile fields that should not change the logical identity, such as server receipt time or retry-specific transport metadata.

**Approved decision: Option A.** The fingerprint represents the complete logical submission, including task identity.

The implementation must document exactly which fields participate in the canonical payload.

## Technical blocker 2: Image validation

Validate uploaded images using:
- Maximum file size.
- File signature/magic bytes.
- Actual decoding validity.
- Image dimensions.
- Total pixel limits.

Accept:
- JPEG
- PNG
- WebP

Reject:
- Corrupt images.
- Unsupported formats.
- SVG.
- Excessive dimensions or pixel counts.

Hash the original bytes and preserve the original evidence unmodified.

Image validation is not proof of authenticity.

Exact size and pixel limits must be established as configuration values before implementation and covered by tests.

## Technical blocker 3: Idempotency and concurrency

Every logical client submission receives a persistent client-generated UUID.

Enforce uniqueness using:

```text
(organization_id, worker_id, key)
```

Expected behavior:

| Situation | Required result |
|---|---|
| Same key, same payload | Return original result |
| Same key, changed payload | Conflict |
| Two simultaneous requests | Only one logical submission |
| Retry after successful request | Return original result |
| Rejected task resubmission | New submission identity/key |

The uniqueness constraint must be enforced by PostgreSQL, not just application-level checks.

## Technical blocker 4: Timestamp and clock skew

Preserve separate timestamps:

- `captured_at`: Device-reported capture time.
- `received_at`: Server-generated UTC receipt time.
- `reviewed_at`: Server-generated UTC review time.

Flag suspicious future or old capture timestamps for review or reporting.

Do not automatically reject submissions solely because of timestamp anomalies.

Offline synchronization delay is not the same thing as device clock skew.

## Technical blocker 5: Worker outlet assignment history

Maintain assignment history rather than overwriting the current assignment.

The system must preserve:
- Original assignment.
- Assignment start and end.
- Transfer history.
- Task-to-original-assignment relationship.

Existing tasks must remain valid after transfer.

Legitimate offline completion must still synchronize against the original task and assignment history.

## Technical blocker 6: Outlet timezone

Store timestamps in UTC.

Use each outlet's IANA timezone for:
- Service dates.
- Task generation.
- Deadlines.
- Overdue calculations.
- Reporting.

Explicitly handle daylight-saving transitions where applicable.

Do not assume the server timezone or browser timezone is the outlet timezone.

## Technical blocker 7: API and database security

Enforce:
- Consistent API error responses.
- Correct HTTP status mappings.
- Restricted database privileges.
- Organization-scoped queries.
- Parameterized SQL.
- Secure logging.
- Server-side authorization.
- Safe handling of secrets.

PostgreSQL Row-Level Security (RLS) will be evaluated as defense in depth.

Before enabling RLS, verify connection-pooling behavior, transaction-scoped tenant context, background-job context and protection against tenant context leakage.

RLS must not be treated as a substitute for correct application authorization.

## Technical blocker 8: Roadmap dependencies and route-to-service mapping

Every API endpoint must have a documented contract.

For each endpoint, document:

1. HTTP method and URL.
2. Authentication requirements.
3. Role and permission requirements.
4. Request schema.
5. Response schema.
6. Controller.
7. Service.
8. Tables read and modified.
9. Transaction boundary.
10. Expected error codes.
11. Idempotency requirements.
12. Acceptance and edge-case tests.

No endpoint should be implemented without understanding its business rules and dependencies.

---

# 7. Core data model – conceptual entities

The domain model below remains conceptual. The authentication entities have now been mapped to Drizzle tables and an initial migration has been generated; it has not been applied.

| Entity | Purpose |
|---|---|
| organizations | Tenant/company records |
| users | Login identities and roles |
| `user_login_identifiers` | Globally unique normalized email and Employee ID values linked to a canonical user |
| `password_credentials` | Argon2id password hash associated with a canonical user |
| `auth_sessions` | Per-device sessions, client type, expiry and revocation state |
| `refresh_token_records` | SHA-256 hashes of opaque refresh tokens, family membership, rotation and replay state |
| `password_reset_tokens` | Hashed, single-use, short-lived reset tokens |
| `auth_rate_limit_buckets` | PostgreSQL coordination buckets keyed by HMAC-SHA-256 digests of source IP and normalized identifier |
| outlets | Restaurant locations and timezones |
| admin_outlet_assignments | Exclusive Admin-to-outlet ownership |
| workers | Worker profiles |
| worker_outlet_assignments | Historical worker assignments |
| supervisors | Supervisor profiles or role-linked users |
| supervisor_outlet_assignments | Supervisor eligibility per outlet |
| shifts | Shift definitions |
| worker_shifts | Worker-to-shift associations |
| sop_templates | Reusable SOP definitions |
| sop_template_versions | Version history |
| sop_tasks | Tasks within SOP versions |
| generated_checklists | Historical generated checklist snapshots |
| tasks | Individual assigned task instances |
| submissions | Worker submission records |
| evidence_uploads | Upload lifecycle and cleanup registry |
| submission_evidence | Submission-to-evidence association |
| reviews | Supervisor review records |
| idempotency_records | Request identity and retry handling, if separate from submissions |
| background_job_metadata | Application-level job tracking where required |

Each canonical user belongs to exactly one organization initially. Multi-organization membership is deferred. The backend schema includes a minimal `organizations` table as the tenant anchor required by auth foreign keys; it is not an organization-management implementation. Every auth record linked to a user carries tenant context and uses tenant-aware foreign keys. Login identifier uniqueness is global across organizations and identifier types after trimming and lowercasing. The database trim check covers ECMAScript whitespace, to match the Zod normalization behavior.

The authentication schema uses UUID primary keys, timestamptz fields, unique token hashes, and constraints for normalized identifiers, one active refresh token per unique session family, and expiry bounds for Management (12-hour idle / 7-day absolute) and Worker (7-day idle / 30-day absolute) sessions. SHA-256 token digests and HMAC-SHA-256 rate-limit digests are format-checked; raw refresh/reset tokens, IP addresses and account identifiers are not stored in their respective records. A same-tenant/session/family predecessor foreign key retains refresh-token replay history. Migration-defined trigger functions, trigger enablement and role grants are custom SQL not represented by the Drizzle schema snapshot; preserve and integration-test these statements when regenerating migrations. No outlet, worker, SOP, task, submission or other business-domain table is included in this migration.

### Important data integrity principles

- Every tenant-owned record must be associated with the correct organization.
- Foreign keys must preserve valid relationships.
- Unique constraints must enforce critical business invariants.
- Historical assignment and SOP records must not be destroyed by routine updates.
- Database migrations must be version-controlled.
- Avoid storing the same authoritative business fact in multiple unrelated places.

The final business-domain ERD, its indexes, constraints and deletion policies must be designed before domain migrations are created. The generated authentication migration must be reviewed and validated against a disposable test database before it is applied to a real environment.

---

# 8. API design principles

The backend will expose versioned REST endpoints.

A possible route organization is:

```text
/api/v1/auth
/api/v1/organizations
/api/v1/outlets
/api/v1/workers
/api/v1/assignments
/api/v1/shifts
/api/v1/sops
/api/v1/tasks
/api/v1/submissions
/api/v1/evidence
/api/v1/sync
/api/v1/reviews
/api/v1/analytics
```

The authentication endpoints are implemented. Initial authenticated outlet routes are also implemented; other route groups remain proposed and their endpoint contracts are not finalized.

### API response consistency

Success and error responses should follow consistent conventions.

For example, an error response should communicate:
- A stable error code.
- A human-readable message.
- Optional validation details.
- A request/correlation identifier where appropriate.

Use correct HTTP status codes, including:
- `400` – Invalid request.
- `401` – Unauthenticated.
- `403` – Unauthorized.
- `404` – Resource not found or intentionally concealed.
- `409` – Conflict or idempotency mismatch.
- `429` – Rate limit exceeded.
- `422` – Semantically invalid input.
- `500` – Unexpected server error.

Do not expose stack traces, secrets, SQL details or sensitive user information to clients.

---

# 9. Submission and offline synchronization lifecycle

The submission workflow is one of the most critical parts of the entire system.

```text
Worker opens assigned task
          |
          v
Worker completes task
          |
          v
Photo captured if required
          |
          v
Submission saved locally
          |
          v
PENDING_SYNC
          |
          v
Connectivity available
          |
          v
Server authentication and validation
          |
          v
Evidence upload preflight
          |
          v
Evidence upload
          |
          v
Transactional revalidation
          |
          v
Submission and evidence committed
          |
          v
AWAITING_REVIEW
          |
          v
Supervisor assignment
          |
          v
Supervisor reviews
       /       \
      v         v
  APPROVED   REJECTED
```

### Required guarantees

- No duplicate logical submission.
- No client-controlled evidence storage paths.
- No submission against an unauthorized task.
- No loss of valid offline work merely because the worker changed outlets.
- No dashboard counting of unseen local submissions.
- No cleanup deletion of evidence that has been attached.
- No silent mutation of historical task or SOP snapshots.

Pending Worker submissions remain in the device-local outbox across authentication expiry. Reauthentication is required before synchronization resumes; expiry must not discard queued work. The server validates the reauthenticated Worker against the original task and historical assignment when accepting a legitimate submission after an outlet transfer. The state remains `PENDING_SYNC` until the server commits receipt, after which it becomes `AWAITING_REVIEW`.

---

# 10. Security and tenant isolation

Security must be designed into the backend from the first implementation stage.

### Organization isolation

Every request must establish the authenticated user's organization context.

Every service and repository query must enforce the appropriate organization boundary.

Never trust organization IDs, worker IDs, outlet IDs or roles supplied by the client without validating their relationship to the authenticated user.

### Authentication, sessions and browser security

- Use the approved identity, JWT, refresh-token and session rules in §4.1. Validate the session and current account permissions server-side on every request.
- Use in-memory browser access tokens and `Secure`, `HttpOnly` refresh-token cookies; do not persist authentication tokens in `localStorage`.
- Protect cookie-authenticated operations against CSRF and configure explicit allowed CORS origins. Prefer same-site frontend/backend deployment where feasible.
- Keep Worker offline task and outbox storage separate from credentials. A future React Native client uses OS-backed Keychain/Keystore storage.
- Apply the approved password policy and rate limits. Return generic authentication failures, use HTTP `429` for throttling, and never log passwords, tokens or reset secrets.

### Database access

- Use parameterized queries or safe ORM operations.
- Avoid unrestricted database credentials.
- Separate application privileges from migration privileges where appropriate.
- Do not expose database credentials to either frontend.
- Verify RLS and connection-pooling behavior before relying on RLS.

### Evidence access

- Authorize evidence access against the associated organization, task and submission.
- Do not expose unrestricted object-storage credentials.
- Use server-controlled object keys.
- Keep evidence retrieval behind an authorization-aware mechanism.

### Logging

Log useful operational information without recording:
- Passwords.
- Authentication secrets.
- Raw tokens.
- Sensitive image contents.
- Unnecessary personal data.

---

# 11. Implementation roadmap – Stage D onward

Implementation must follow dependency order. Do not start all modules simultaneously.

| Stage | Scope | Main outcome |
|---|---|---|
| D1 | Backend foundation and authentication | Running Fastify API, database connection, auth foundation |
| D2 | Organization, outlet and worker management | Tenant structure and core management APIs |
| D3 | Worker assignment history and shifts | Correct assignment and shift rules |
| D4 | SOP templates and versioning | Versioned SOP management |
| D5 | Task generation and assignment | Reliable daily task generation |
| D6 | Submissions and evidence storage | Secure submission workflow |
| D7 | Offline sync and idempotency | Reliable retry and synchronization |
| D8 | Supervisor review | Round-robin review assignment and decisions |
| D9 | Dashboards and analytics | Server-backed compliance metrics |
| D10 | Evidence orphan cleanup | Safe lifecycle cleanup |
| D11 | AI photo relevance | Deferred optional integration |

### Dependency order

1. Authentication and organization management.
2. Outlet and Worker management.
3. Worker outlet assignment history.
4. SOP templates and shift management.
5. Task generation and assignment.
6. Task submission and evidence storage.
7. Offline synchronization and idempotency.
8. Supervisor review.
9. Dashboards and analytics.
10. Evidence orphan cleanup.
11. AI photo relevance integration.

Do not begin a dependent stage until its prerequisites and acceptance tests are complete.

---

# 12. Frontend integration and migration strategy

The existing frontend applications must be preserved.

### Worker app

Retain:
- Existing screens and navigation.
- Existing task workflow.
- Existing offline outbox.
- Existing local command-journal/recovery behavior.
- Existing photo-capture experience.
- Existing UI and business rules.

Replace mock services with real API adapters incrementally.

The backend integration must not break the local-first offline workflow.

### Owner dashboard

Retain:
- Owner workflows.
- Admin workflows.
- Supervisor workflows.
- Outlet and worker management screens.
- SOP management screens.
- Review screens.
- Existing navigation and layout.

Replace mock stores and data services with server-backed APIs incrementally.

### Integration principle

Do not rewrite the frontends just because a backend is being introduced.

First map existing frontend services, stores, types and workflows to the backend contracts. Introduce only the adapters and changes genuinely required.

---

# 13. Testing and acceptance requirements

Every stage must include tests before it is considered complete.

### General tests

- Valid and invalid authentication.
- Role and permission enforcement.
- Organization isolation.
- Invalid IDs and cross-tenant access attempts.
- Database constraint behavior.
- Correct API status codes.
- Error response consistency.

### Authentication and session tests

- Worker login using Employee ID and email; management login using email.
- Generic failure behavior for invalid credentials and inactive users, without account-enumeration clues.
- Identity-to-organization resolution and rejection of cross-organization resource access, including requests that alter client-provided IDs.
- Current role, account status and outlet permissions enforced from server-side records rather than token or request-supplied permissions.
- Required JWT claims, ten-minute expiry, session validation and denial after logout or expiry.
- Separate device sessions; refresh rotation; replay detection revoking the affected token family.
- Management and Worker idle/absolute expiry limits.
- Password hashing and policy, current-password verification, single-use reset tokens, and revocation of all active sessions after a successful reset.
- Rate limiting by source IP and normalized identifier, progressive delays, HTTP `429`, and no permanent account lockout.
- CSRF protection for cookie-authenticated operations and explicit CORS origin behavior.
- Authentication secrets are absent from logs.
- Pending Worker outbox records survive expiry and cannot synchronize until reauthentication; synchronization still respects historical task/assignment authorization.

### Business-rule tests

- Exclusive Admin outlet assignments.
- Worker outlet transfer history.
- Existing tasks surviving worker transfer.
- No new tasks for a previous outlet after transfer.
- Historical SOP snapshot preservation.
- Deterministic task generation.
- Off-shift generation rule.
- Round-robin Supervisor assignment.

### Submission and evidence tests

- Same idempotency key and same payload.
- Same idempotency key and changed payload.
- Concurrent duplicate submissions.
- Offline retry.
- Upload authorization race.
- Invalid and corrupt images.
- Evidence attachment during cleanup.
- Failed deletion retry.
- Unauthorized evidence retrieval.

### Time and reporting tests

- Outlet-local service dates.
- UTC timestamp persistence.
- Daylight-saving transitions.
- Future and old capture timestamps.
- Offline synchronization delays.
- Dashboard counts excluding local-only submissions.

A stage is complete only when its acceptance criteria and relevant regression tests pass.

---

# 14. Decisions that must not be silently changed

The following are approved authentication/session decisions or finalized V3 decisions. Approval of these items does not mean every remaining V3 implementation detail has been approved.

1. Keep two separate frontends.
2. Keep Admin and Supervisor inside the Owner Dashboard.
3. Use the proposed modular-monolith architecture.
4. Use PostgreSQL as the central source of truth.
5. Preserve historical SOP snapshots.
6. Preserve worker outlet assignment history.
7. Keep worker assignments Admin/server-controlled.
8. Enforce exclusive Admin outlet ownership.
9. Use Supervisor round-robin assignment per outlet.
10. Use `generationCrew = onShift || crew`.
11. Distinguish local `PENDING_SYNC` from server `AWAITING_REVIEW`.
12. Use server-controlled evidence paths and upload preflight.
13. Use an evidence upload registry and atomic cleanup claims.
14. Use JCS canonicalization and SHA-256 submission fingerprinting.
15. Enforce persistent submission UUID idempotency.
16. Preserve capture, receipt and review timestamps separately.
17. Use outlet IANA timezones for business dates and deadlines.
18. Validate image format, decoding, dimensions and pixel limits.
19. Evaluate RLS with connection-pooling safety.
20. Defer AI photo relevance until after core backend delivery.
21. Use one canonical user identity with exactly one organization per user initially; defer multi-organization membership.
22. Use globally unique login identifiers after trimming and lowercasing across organizations and identifier types. Workers use Employee ID or email; management users use email.
23. Use EdDSA/Ed25519 ten-minute JWT access tokens with `sub`, `sid`, `iss`, `aud`, `iat`, `exp` and `jti`; outlet permissions are never authoritative token claims.
24. Use cryptographically random opaque refresh tokens, store SHA-256 hashes only in PostgreSQL, rotate transactionally on every refresh, detect reuse and revoke the affected token family.
25. Maintain per-device sessions with 12-hour idle / 7-day absolute Management expiry and 7-day idle / 30-day absolute Worker expiry. Logout revokes the current session.
26. Keep browser access tokens in memory and refresh tokens in `Secure`, `HttpOnly` cookies; never store authentication tokens in `localStorage`. Keep offline outbox data separate from credentials.
27. Require CSRF protection for cookie-authenticated operations, explicit CORS origins and same-site deployment where feasible. Future React Native credentials use OS-backed Keychain/Keystore storage.
28. Use Argon2id with initial `m=19456 KiB, t=2, p=1` parameters (configurable and benchmarked), a 12-character minimum, long passphrases, a generous maximum, compromised-password checks, no arbitrary periodic changes and current-password verification for password changes.
29. Use single-use random short-lived reset tokens, store only hashes, deliver to verified email, and revoke all active sessions after successful reset. Mandatory MFA is deferred, but the architecture remains extensible.
30. Rate-limit by source IP and normalized account identifier with progressive delays, generic failures and HTTP `429`; do not permanently lock accounts or add Redis. Use PostgreSQL-backed coordination if multiple API instances require it.
31. Account deactivation and successful password reset revoke all active sessions.
32. Preserve pending offline Worker submissions after session expiry and require reauthentication before synchronization.
33. Enforce Owner, Admin, Supervisor and Worker access against current server-side organization, outlet, assignment and resource scope on every request; preserve historical Worker-task synchronization after transfers.

---

# 15. Items requiring explicit technical specification before implementation

These are not reasons to redesign V3. They are details that must be resolved while turning the architecture into implementable contracts.

| Item | Required clarification |
|---|---|
| Authentication API and identity resolution | Authentication handlers are implemented. Frontend adapters still need to connect to the API. |
| Token implementation | Private-key storage/rotation and concrete issuer/audience values; consumed-token retention policy and cleanup operation; verify transactional/concurrency behavior under deployment conditions |
| Password implementation | Exact maximum length, compromised-password data source/check method, reset-token lifetime, and verified-email delivery mechanism |
| Browser security configuration | Exact production CORS origins, cookie name/domain/path/`SameSite` attributes, CSRF token mechanism and trusted-proxy configuration |
| Rate limiting | Thresholds and progressive-delay schedule, HMAC key provisioning/rotation, PostgreSQL coordination details if multiple instances are used, and behavior if coordination is unavailable |
| Session event policy | Definition of activity for idle expiry, session behavior for security events beyond approved logout, account-deactivation and password-reset revocation rules |
| Database | Generated auth schema/migration is the initial auth baseline, not applied. Run trigger/privilege integration tests in a disposable PostgreSQL database; confirm the target PostgreSQL version supports `gen_random_uuid()` and review logical-replication behavior; the complete business-domain ERD remains open. |
| RLS | Exact tenant context mechanism and pool-safety tests |
| Image limits | Configurable maximum bytes, dimensions and pixels |
| Upload lifecycle | Exact registry states, lease rules and failure recovery |
| Idempotency | Exact canonical payload fields and retention policy |
| API contracts | Auth request/response shapes are specified; domain API request/response schemas and endpoint permissions remain open |
| Time rules | Exact deadline and service-date boundary semantics |
| Deployment | Production hosting, backups, secrets and storage configuration |
| Frontend integration | Exact mapping of existing mock services to API adapters |

These details should be documented and reviewed before the corresponding code is written.

---

# 16. Working protocol for GitHub Copilot Agent

Copilot must follow these rules:

1. Read the existing repository and architecture documentation before making changes.
2. Preserve completed Stage A–C functionality.
3. Do not independently redesign the architecture.
4. Do not introduce unapproved technologies.
5. Do not make broad frontend refactors.
6. Do not create database tables before the schema and migration plan are reviewed.
7. Do not implement multiple stages in one uncontrolled change.
8. Keep business logic in services, not route handlers.
9. Include tests for every important business rule.
10. Report changed files, commands run, test results and unresolved issues.
11. Stop at the end of each approved stage.
12. Wait for explicit approval before moving to the next stage.

### Required completion report after every stage

Copilot must provide:

- What was implemented.
- Files created or modified.
- Database migrations created.
- API endpoints added.
- Business rules enforced.
- Tests executed and results.
- Known limitations.
- Any architecture deviations proposed.

No deviation is accepted without review.

---

# Final architecture principle

**The backend must adapt to the existing Restaurant SOP application—not force the existing application to be rebuilt around the backend.**

The objective is a reliable, secure, multi-tenant SOP compliance system that handles real restaurant workflows, including offline work, evidence uploads, historical records, task generation and supervisor review.

The authentication and session decisions in §4.1 are approved. This document otherwise remains the consolidated V3 backend specification for review and becomes the implementation source of truth after the remaining technical specifications are reviewed and approved.
