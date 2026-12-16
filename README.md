# Restaurant SOP Compliance App

A role-based app for daily restaurant SOP checklists, photo evidence, Supervisor review and compliance reporting. The current product is a **frontend-only demonstration**: Owner, Admin and Supervisor use `owner-dashboard/`, while Workers use the separate `worker-app/`. Both applications currently use independent mock data and local storage.

## Documentation

- [System architecture](ARCHITECTURE.md) — current frontend structure and high-level V3 system architecture.
- [V3 backend architecture](backend_architecture.md) — complete proposed backend design, finalized decisions and technical specifications still pending approval.

## Applications

| App | Stack | Roles | Development URL |
|---|---|---|---|
| [`worker-app/`](worker-app) | React, Vite, TypeScript, Tailwind v4, React Router | Worker | http://localhost:5180 |
| [`owner-dashboard/`](owner-dashboard) | Next.js App Router, TypeScript, Tailwind v4 | Owner, Admin, Supervisor | http://localhost:3100 |

Admin and Supervisor do not have separate frontend applications; their workflows are part of `owner-dashboard/`.

## Implemented frontend capabilities

These features run on mock data and are not backed by a shared server:

- **Worker:** assigned task list and details, in-app camera capture, submission history, rejected-task resubmission and a local offline/sync demonstration.
- **Owner:** organization-wide mock overview and outlet performance; outlet and Admin management; reports, activity, CSV export and profile.
- **Admin:** assigned-outlet management; Worker and Supervisor management; SOP template editing/versioning and outlet assignments; review assignment, reports, activity, CSV export and profile.
- **Supervisor:** assigned-outlet review queue and approval/rejection; checklist and Worker inspection, history and performance views.

The management application persists mock changes in its browser-side store. The Worker App has its own local store. A Worker submission or an Admin-side assignment change does not synchronize between the applications.

Management data and changes (including SOP and review mock data) are held in the browser-side store. To reset the management demo, clear site data for `localhost:3100`.

### Worker demo accounts

Password for each account: `1234`.

| Employee ID | Name | Outlet | Shift |
|---|---|---|---|
| EMP-1001 | Rahul Sharma | Spice Route – Bandra West | Full day (both checklists) |
| EMP-1063 | Priya Nair | Tandoor Tales – Koramangala | Morning (Start of Day) |
| EMP-1127 | Imran Qureshi | Biryani Junction – Banjara Hills | Evening (End of Day) |

Each account starts with one approved, one pending-review and one rejected task so the task states can be explored immediately.

**Camera:** photos are captured using the in-app camera (`getUserMedia`); there is no file-picker or gallery fallback. Browsers require `https://` or `localhost` for camera access. For phone testing over Wi-Fi, use HTTPS (for example, a tunnel) or Chrome's “Insecure origins treated as secure” flag for the LAN address.

**Offline demonstration:** open the menu (☰) and enable **Simulate offline**. New submissions are stored locally as *Waiting for Sync* and survive a page refresh. When connectivity returns or simulation is disabled, the mock upload flow runs. This does not upload data to a backend.

**Simulated values:** GPS, distance, geofence outcomes and device capture times are mock/device-reported values. They are not trusted evidence or server-enforced checks.

### Compliance metrics

The frontend metric definitions are in `owner-dashboard/utils/compliance.ts`:

- **Compliance:** approved on-time tasks ÷ tasks due × 100.
- **Risk bands:** On track ≥ 85%, Needs attention ≥ 65%, Critical < 65%; N/A when no tasks are due.
- **Overdue:** a separate flag based on the task deadline and qualifying submission/review state; it is not itself a workflow status.

The mock calculations demonstrate business rules. Backend analytics must use server-received records and follow the V3 specification.

## Backend foundation and proposed architecture

The D1 backend foundation is in `backend/`. It currently includes:

- Fastify with TypeScript and Zod-validated environment configuration.
- A PostgreSQL connection pool and Drizzle ORM setup.
- Drizzle tables for authentication identities, credentials, sessions, refresh/reset tokens and rate-limit buckets, plus a minimal organization tenant anchor.
- Zod request/response contracts and working authentication handlers for login, refresh, logout, current session, password change/reset and account setup.
- Tenant-scoped outlet, Admin/Supervisor/Worker profile, and assignment-history schema plus authenticated outlet read/create/update/ownership routes.
- Additive migrations `0000`–`0002` applied and verified on the existing local `restaurant_sop` database; the database was not reset or recreated.
- Liveness (`/health`) and database-readiness (`/ready`) endpoints.
- Central error handling, structured logs with sensitive-field redaction and graceful shutdown.

The organization/outlet API slice is not yet integrated into either frontend. People-management workflows, development seeds, SOPs, task generation, Worker submissions, evidence storage, offline API synchronization, Supervisor review and operational analytics remain incomplete.

The broader V3 proposal, still pending final review, describes the target stack:

| Layer | V3 target technology |
|---|---|
| Runtime and language | Node.js + TypeScript |
| HTTP API | Fastify |
| Validation | Zod |
| Central database | PostgreSQL |
| ORM and migrations | Drizzle ORM |
| Background jobs | pg-boss |
| Evidence storage | MinIO |

The target remains a modular monolith, with PostgreSQL as the central source of truth. pg-boss and MinIO are proposed but are not part of the D1 foundation. The V3 document distinguishes approved decisions from proposed implementation details and specifications still requiring review.

## Repository structure

```text
.
├── README.md
├── ARCHITECTURE.md
├── backend_architecture.md       # V3 backend specification and pending decisions
├── .gitignore
├── .claude/                      # Repository tooling/configuration
├── backend/                      # D1 foundation and auth schema/contracts; no auth endpoints
│   ├── src/
│   │   ├── config/
│   │   ├── database/
│   │   ├── middleware/
│   │   ├── modules/auth/          # Zod auth request/response contracts only
│   │   ├── modules/health/
│   │   ├── plugins/
│   │   └── shared/
│   ├── tests/
│   ├── drizzle/                   # Generated auth migration; not applied
│   ├── drizzle.config.ts
│   ├── package.json
│   └── tsconfig.json
├── owner-dashboard/
│   ├── app/                      # Next.js routes
│   ├── components/
│   ├── config/
│   ├── data/                     # Mock data
│   ├── features/
│   ├── hooks/
│   ├── services/                 # Mock services and business rules
│   ├── tests/
│   ├── types/
│   ├── utils/
│   └── package.json
├── worker-app/
│   ├── src/                      # React/Vite application
│   ├── tests/
│   └── package.json
```

There is currently no backend project directory.

## Development setup

Run each app from its own directory. Install its dependencies, then start the development server:

```powershell
cd worker-app
npm install
npm run dev
```

```powershell
cd owner-dashboard
npm install
npm run dev
```

Both frontend apps define `npm run typecheck`, `npm test` and `npm run build`. The Worker build runs TypeScript and Vite; the Owner Dashboard build runs Next.js. These commands apply to the respective app directory.

For the backend, set `DATABASE_URL` in a local `backend/.env` file using `backend/.env.example` as a guide, then run:

```powershell
cd backend
npm install
npm run dev
```

`/health` is a liveness check; `/ready` checks PostgreSQL connectivity. Backend checks are `npm test`, `npm run typecheck` and `npm run build`. `npm run db:generate` generates migrations from the Drizzle schema; `npm run db:migrate` first checks that `MIGRATION_DATABASE_URL` connects directly as the restricted `restaurant_sop_migrator` role with the expected memberships, ownership and grants, then applies migrations using that URL. It never uses `DATABASE_URL`, and application startup does not run migrations. `DATABASE_URL` is reserved for the non-owner runtime role. Create each dedicated application database first, then run `backend/drizzle/roles.sql` as a PostgreSQL superuser connected to that database. Role creation is an explicit DBA step and roles are cluster-wide; database and schema grants apply to the current database. Configure role passwords through the deployment secret manager. Never give the runtime login membership in `restaurant_sop_migrator`.

The initial auth migration has not been applied. No business-domain schema is included. PostgreSQL integration tests require separate connections for `TEST_DATABASE_URL` (the migrator) and `TEST_RUNTIME_DATABASE_URL` (the runtime role). They may target `restaurant_sop` on `localhost:5432`; migrations and tests run only in a randomly named temporary schema, which is dropped afterward. Alternatively, use `restaurant_sop_test` on an explicit non-5432 port. The migrator must be able to create/drop schemas, and the runtime URL must authenticate as `restaurant_sop_runtime`. Provision the roles first and never point these URLs at a production database. `npm test` does not load `.env`, so set both variables in the shell. Run only the integration test from PowerShell with:

```powershell
cd backend
$env:TEST_DATABASE_URL = 'postgresql://restaurant_sop_migrator:<password>@127.0.0.1:5432/restaurant_sop'
$env:TEST_RUNTIME_DATABASE_URL = 'postgresql://restaurant_sop_runtime:<password>@127.0.0.1:5432/restaurant_sop'
node --test tests/auth-schema.integration.test.ts
Remove-Item Env:TEST_DATABASE_URL
Remove-Item Env:TEST_RUNTIME_DATABASE_URL
```

## Current limitations

- The frontends have separate mock stores, authentication flows and local state; there is no shared persistence or authorized assignment API.
- Worker uploads are simulated. The dashboard cannot see local-only submissions, and `PENDING_SYNC` must not be treated as server-side `AWAITING_REVIEW`.
- Frontend permission checks are demonstrations, not a security boundary. Server-side authentication, authorization and tenant isolation require the backend.
- The mock model has one seeded organization and no tenant identifier, so cross-organization isolation cannot be demonstrated.
- Worker-facing assignment actions, real upload/idempotency, server-generated tasks and production evidence storage are not implemented.
- Management mock changes are stored in the browser. To reset them, clear site data for `localhost:3100`.
