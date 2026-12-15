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

## Proposed backend (not implemented)

The consolidated V3 proposal, pending final review, describes a shared REST backend using:

| Layer | Proposed technology |
|---|---|
| Runtime and language | Node.js + TypeScript |
| HTTP API | Fastify |
| Central database | PostgreSQL |
| ORM and migrations | Drizzle ORM |
| Background jobs | pg-boss |
| Evidence storage | MinIO |

The target is a modular monolith and PostgreSQL is intended to become the central source of truth. **No backend modules, API, database, migrations or backend setup commands exist in this repository yet.** The V3 document distinguishes finalized architecture decisions from proposed implementation details and specifications still requiring approval.

## Repository structure

```text
.
├── README.md
├── ARCHITECTURE.md
├── backend_architecture.md       # V3 proposal; backend not implemented
├── .gitignore
├── .claude/                      # Repository tooling/configuration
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

Both apps define `npm run typecheck`, `npm test` and `npm run build`. The Worker build runs TypeScript and Vite; the Owner Dashboard build runs Next.js. These commands apply to the respective app directory. No backend install or run command is available yet.

## Current limitations

- The frontends have separate mock stores, authentication flows and local state; there is no shared persistence or authorized assignment API.
- Worker uploads are simulated. The dashboard cannot see local-only submissions, and `PENDING_SYNC` must not be treated as server-side `AWAITING_REVIEW`.
- Frontend permission checks are demonstrations, not a security boundary. Server-side authentication, authorization and tenant isolation require the backend.
- The mock model has one seeded organization and no tenant identifier, so cross-organization isolation cannot be demonstrated.
- Worker-facing assignment actions, real upload/idempotency, server-generated tasks and production evidence storage are not implemented.
- Management mock changes are stored in the browser. To reset them, clear site data for `localhost:3100`.
