# Restaurant SOP Compliance — Frontend Architecture

> **Status (15 Dec 2026)**
> - **v1 is implemented:** a single-role owner dashboard plus the worker app, on mock data.
> - **v2 is approved and not yet implemented:** the four-role design (Owner, Admin, Supervisor, Worker) described in this document.
> - Sections tagged **[v1]** describe code that exists today.
> - Sections tagged **[v2]** describe approved behaviour that is still to be built.
>
> **Scope: frontend only.**
> - There is no backend, database, migration, real authentication or server infrastructure.
> - Every rule here is *simulated* by centralised mock data and mock services, so that real REST APIs can replace them later.
> - Simulated rules (permission checks, timestamps, geofencing) are **not security**. They show the behaviour the backend must enforce.

---

## 1. Applications

| App | Stack | Who uses it | Primary device |
|---|---|---|---|
| `owner-dashboard/` | Next.js (App Router), TypeScript, Tailwind v4, Lucide | Owner, Admin, Supervisor | Desktop / tablet, responsive |
| `worker-app/` | React, Vite, TypeScript, Tailwind v4, React Router, Lucide | Worker | Low-end Android phones |

* **Folder name:** `owner-dashboard/` keeps its name even though it serves three roles. Renaming it would break scripts and links for no benefit.
* **Separate data:** the two apps keep separate mock data. Shared IDs (outlets, workers) keep the demo story consistent.
* **Visible gap:** a photo taken in the worker app does not appear in the dashboard until a real backend connects the two apps. This gap is intended.

---

## 2. Roles and permissions [v2]

Hierarchy: **Owner → Admin → Supervisor → Worker**.

What each role may access:

* **Owner:** the whole organisation.
* **Admin:** only the outlets they currently own (§5).
* **Supervisor:** only the outlets they are assigned to.
* **Worker:** only their own tasks and submissions.

### Permission matrix

| Capability | Owner | Admin | Supervisor | Worker |
|---|---|---|---|---|
| View outlets | All | Owned outlets | Assigned outlets | Own outlet (name only) |
| Create / edit / (de)activate Admins | ✅ | — | — | — |
| Assign / reassign outlets to Admins | ✅ | — | — | — |
| View Admin details and performance | ✅ | Self only | — | — |
| View Supervisor details and performance | ✅ read-only | Owned outlets | Self only | — |
| Create / edit / (de)activate Supervisors and Workers | — | Owned outlets (a Supervisor who also works for another Admin can only be removed from your outlets, not deactivated) | — | — |
| Assign Supervisors / Workers to outlets | — | Owned outlets only | — | — |
| Create / version / publish SOP templates | — | ✅ own templates (library shared read-only with all Admins) | — | — |
| Assign SOPs to outlets | — | Owned outlets only | — | — |
| View checklists, submissions, review history | All | Owned outlets | Assigned outlets | Own only |
| Reassign pending reviews / manage unassigned pool | — | Owned outlets | — | — |
| Approve / reject submissions | — | — (no escalation in scope) | Only items currently assigned to them | — |
| Capture / submit / resubmit task photos | — | — | — | Own tasks |
| Reports and analytics | Organisation | Owned outlets | Assigned outlets (basic) | Own progress |
| Activity logs | All | Own actions and owned outlets | — | — |
| Edit own profile | ✅ | ✅ | ✅ | Photo and contact number only |

The Owner does **not** manage SOP templates or day-to-day users.

---

## 3. Routes

### [v1] today

* **Dashboard:** `/`, `/outlets`, `/outlets/[outletId]`, `/outlets/[outletId]/workers`, `/outlets/[outletId]/workers/[workerId]`.
* **Worker app:** `/login`, `/`, `/history`.

### [v2] target — owner-dashboard

| Role | Routes |
|---|---|
| Public | `/login` (mock sign-in with demo accounts for each role; inactive accounts are refused) |
| Owner | `/owner`, `/owner/outlets`, `/owner/outlets/[outletId]`, `/owner/admins`, `/owner/admins/[adminId]`, `/owner/supervisors`, `/owner/supervisors/[supervisorId]`, `/owner/reports`, `/owner/activity`, `/owner/profile` |
| Admin | `/admin?outlet=`, `/admin/sops`, `/admin/sops/[sopId]`, `/admin/assignments`, `/admin/outlets`, `/admin/outlets/[outletId]`, `/admin/users?tab=workers\|supervisors`, `/admin/users/workers/[workerId]`, `/admin/users/supervisors/[supervisorId]`, `/admin/reviews?tab=pending\|decided`, `/admin/reports?outlet=`, `/admin/activity`, `/admin/profile` |
| Supervisor | `/supervisor`, `/supervisor/reviews`, `/supervisor/checklists`, `/supervisor/workers`, `/supervisor/workers/[workerId]`, `/supervisor/history`, `/supervisor/reports`, `/supervisor/profile` |

* **Role layouts:** each role segment has its own `layout.tsx` that checks the role.
* **Shared sidebar:** one shared shell builds the collapsible sidebar from each role's menu.
* **Moved pages:** the current `/` and `/outlets` pages move under `/owner`. `/` then sends the signed-in user to their role's home page.
* **Date in the URL:** the report date or date range stays in the URL (`?from=&to=`) so it survives drill-down.

### [v2] target — worker-app

`/login`, then `/` (Home), `/tasks`, `/tasks/:taskId`, `/submissions` and `/profile`, with a bottom navigation bar.

---

## 4. Data model and relationships [v2]

```mermaid
erDiagram
  ADMIN ||--o{ OUTLET_ADMIN_ASSIGNMENT : "holds (history)"
  OUTLET ||--o{ OUTLET_ADMIN_ASSIGNMENT : "owned via (≤1 open)"
  OUTLET ||--o{ SUPERVISOR_OUTLET : staffs
  SUPERVISOR ||--o{ SUPERVISOR_OUTLET : "assigned to"
  OUTLET ||--o{ WORKER : employs
  SOP_TEMPLATE ||--o{ SOP_VERSION : versions
  SOP_VERSION ||--o{ SOP_ASSIGNMENT : "assigned as"
  SOP_ASSIGNMENT }o--o{ OUTLET : "applies to"
  SOP_ASSIGNMENT ||--o{ DAILY_CHECKLIST : generates
  OUTLET ||--o{ DAILY_CHECKLIST : "one per assignment per day"
  DAILY_CHECKLIST ||--o{ TASK_INSTANCE : contains
  WORKER ||--o{ TASK_INSTANCE : "assigned"
  TASK_INSTANCE ||--o{ SUBMISSION : "attempts"
  SUBMISSION ||--o{ REVIEW_ASSIGNMENT : "assignment history (≤1 open)"
  SUBMISSION ||--o| REVIEW_DECISION : "decided by"
  OUTLET ||--|| REVIEW_ROTATION : "round-robin pointer"
```

### Key entities

```ts
type Role = 'OWNER' | 'ADMIN' | 'SUPERVISOR' | 'WORKER';
type AccountStatus = 'ACTIVE' | 'INACTIVE';

interface UserBase {
  id; role; name; email; phone; avatarUri?;
  status: AccountStatus; createdAt; lastActiveAt;
}
interface Admin extends UserBase { role: 'ADMIN' }        // outlets come from OutletAdminAssignment, never stored here
interface Supervisor extends UserBase { role: 'SUPERVISOR' }
interface Worker extends UserBase { role: 'WORKER'; employeeId; outletId; shift; joinedAt }

/** Exclusive ownership, with history. The open record (endedAt = null) is the current owner. */
interface OutletAdminAssignment {
  id; outletId; adminId;
  startedAt; endedAt: string | null;
  assignedBy: string;               // Owner user id
  endReason?: 'REASSIGNED' | 'RELEASED' | 'ADMIN_DEACTIVATED';
}

interface SupervisorOutlet { supervisorId; outletId; since; until: string | null }

// ---- SOPs: three separate concepts ----
interface SopTemplate { id; name; description; category; checklistType: 'START_OF_DAY' | 'END_OF_DAY';
  status: 'DRAFT' | 'PUBLISHED' | 'INACTIVE'; currentVersion; ownerAdminId; createdAt; updatedAt }
interface SopVersion { sopId; version; publishedAt; publishedBy; tasks: SopTaskDefinition[] }   // immutable once published
interface SopTaskDefinition { id; order; title; description; instructions: string[];
  photoRequired: boolean; mandatory: boolean; deadline: 'HH:mm' }
interface SopAssignment { id; sopId; sopVersion; outletIds: string[];
  effectiveFrom; effectiveTo?: string; frequency: 'DAILY' | 'WEEKLY';
  applicableDays: number[];          // 0–6
  deadlineOverrides?: Record<taskId, 'HH:mm'>; active: boolean; createdBy }

/** One per outlet, per SOP assignment, per date. Snapshot of the SOP version: later edits never change it. */
interface DailyChecklist { id; outletId; date; sopAssignmentId; sopId; sopVersion; checklistType; tasks: TaskInstance[] }
interface TaskInstance { id; checklistId; taskDefinitionId; title; instructions; photoRequired; mandatory;
  deadline; assignedWorkerId; submissions: Submission[] }

interface Submission {
  id; taskInstanceId; attempt; clientSubmissionId;   // idempotency key from the phone
  photoUri?; capturedAt; uploadedAt?;                 // uploadedAt = server receipt
  location?: CaptureLocation;
  previousSubmissionId?: string;                      // set on resubmissions
}

/** Who a submission is with. Exactly one open record while it is pending. */
interface ReviewAssignment {
  id; submissionId; outletId;
  supervisorId: string | null;                        // null = outlet-level unassigned pool
  startedAt; endedAt: string | null;                  // reviewer timer starts at startedAt
  reason: 'ROUND_ROBIN' | 'NO_ACTIVE_SUPERVISOR' | 'ADMIN_REASSIGNED' | 'SUPERVISOR_DEACTIVATED' | 'SUPERVISOR_REMOVED_FROM_OUTLET';
  assignedBy: 'SYSTEM' | string;                      // Admin id for manual reassignment
  note?: string;
}

interface ReviewDecision { submissionId; reviewerId; decision: 'APPROVED' | 'REJECTED'; reason?: string; decidedAt }

interface ReviewRotation { outletId; lastAssignedSupervisorId: string | null }

interface ActivityLogEntry { id; at; actorId; actorRole; action; outletId?; targetType; targetId; summary }
```

### Derived values (never stored)

| Value | How it is worked out |
|---|---|
| Admin's accessible outlets | Open `OutletAdminAssignment` records |
| Supervisor's accessible outlets | Open `SupervisorOutlet` records |
| Task status | Latest submission, its open assignment and its decision |
| Overdue flag | Deadline and submission times (§7) |
| Every metric | One central module (§7) |

**Workflow status** (one per task):

* Not submitted
* Waiting for sync
* Awaiting review
* Approved
* Rejected

**Overdue** is a separate flag that can sit alongside any of these (§7).

---

## 5. Exclusive Admin-to-outlet ownership [v2]

### Rules

1. An Admin may own many outlets. An outlet has **at most one** current Admin, and it may have none ("Unassigned").
2. Only the **Owner** can assign, reassign or release outlets. The mock service rejects any other role.
3. **Reassignment is a move, never a share.** In one step, the service:
   - closes the outlet's open record (`endReason: 'REASSIGNED'`);
   - opens a new record for the new Admin.

   The rule module enforces an invariant: at most one open record per outlet.
4. **Access follows the open record only.** The previous Admin loses access immediately: their routes and service calls for that outlet are refused.
   - **Pages that are already open:**
     - Every data request and every action re-checks access against the *current* ownership records; nothing relies on what was cached when the page loaded.
     - The mock store announces each ownership change to other open tabs (a `storage` event / `BroadcastChannel`).
     - Any outlet-scoped page then re-checks its access straight away. If access is gone, it removes the outlet's data from the screen, shows a "You no longer have access to this outlet" toast, and redirects to the Admin's overview.
     - An action already in flight (for example saving an SOP assignment) fails with `ForbiddenError` instead of completing.
   - **With a real backend,** this becomes:
     - a 403 on the next request;
     - re-validation when the window regains focus or on a short poll;
     - optionally, a push message.
5. **History stays with the outlet, not the Admin.** Checklists, submissions, reviews and activity logs are kept.
   - The new Admin sees the outlet's full history, including the time before they took over.
   - The previous Admin keeps their own activity-log entries, shown without links into that outlet.
6. **Deactivating an Admin who still owns outlets is blocked.** The Owner must first move the outlets to another Admin or release them (`endReason: 'RELEASED'`). The Owner overview flags unassigned outlets.

### Owner UI

* **Admin table:** each Admin's outlets appear as chips.
* **Outlet picker:** lists all outlets with their current owner.
  - Outlets owned by another Admin are labelled "Held by ‹name›".
  - Choosing one opens a confirmation dialog: *"Move ‹outlet› from ‹A› to ‹B›? ‹A› loses access immediately; history is kept."*
  - Because the picker only ever moves an outlet, two Admins can never hold the same one.
* **Admin details page:** shows an outlet ownership timeline.

---

## 6. Review assignment: per-outlet round-robin [v2]

### When assignment happens

* A submission is assigned **when it reaches the server** (`uploadedAt`), not when the photo was taken.
* An offline capture is therefore assigned after it syncs.
* In the mock, an "upload" calls the same assignment function a backend would.

### Choosing the reviewer

1. Take the outlet's **active** Supervisors who are currently assigned to that outlet, in a fixed order (assignment start time, then id).
2. Pick the first one after the outlet's `lastAssignedSupervisorId`, wrapping around to the start.
   - If the previous Supervisor has since left the list, start from the beginning.
   - Supervisors who join or leave therefore never break the rotation.
3. Open a `ReviewAssignment` with `reason: 'ROUND_ROBIN'` and move the pointer forward.
4. If there is no eligible Supervisor, open the assignment with `supervisorId: null` and `reason: 'NO_ACTIVE_SUPERVISOR'`. The item goes to that **outlet's unassigned pool**.

Further rules:

* **Separate rotations per outlet.** A Supervisor who covers two outlets sits in two independent rotations.
* **No fixed pairings.** Workers are never permanently paired with Supervisors; every submission is assigned on its own.

### Resubmissions

* A resubmission after a rejection is a **new submission**. It goes through the rotation again and is **not** sent back to the Supervisor who rejected it.
* `previousSubmissionId` links the attempts. The reviewer sees all earlier submissions, photos, rejection reasons and review history for that task.
* **Submissions are append-only.** A resubmission adds a new `Submission` with a higher `attempt` and its own `clientSubmissionId`.
  - Once a submission is stored, its photo, `capturedAt`, `uploadedAt` and location never change.
  - The submission is never deleted or replaced.
  - Review outcomes live in separate `ReviewDecision` records, so recording one doesn't touch the evidence.
  - This applies offline too: a retake creates a new local submission, rather than replacing the queued one.

### Reassignment (Admin only)

* **Who and where:** an Admin can reassign one or more pending items within outlets they own. Allowed targets are:
  - an active Supervisor assigned to the same outlet;
  - the outlet's unassigned pool.
* **History:** each reassignment closes the current `ReviewAssignment` and opens a new one with `reason: 'ADMIN_REASSIGNED'`, `assignedBy` set to the Admin, and an optional note. Every assignment record is kept.
* **Concurrency guard:** a reassignment request carries the expected current assignee. If someone else changed it first, the call fails with "already reassigned, refresh" and nothing changes. Two Admin tabs can't both reassign the same item.
* **Inactive Supervisors:** deactivating a Supervisor, or removing them from an outlet, sends their pending items at that outlet back to the pool:
  - `reason: 'SUPERVISOR_DEACTIVATED'` or `'SUPERVISOR_REMOVED_FROM_OUTLET'`;
  - `assignedBy: 'SYSTEM'`.

  The Admin then decides where these items go. Nothing reassigns itself.

  Only *open* assignments are affected. The Supervisor's closed assignment records, their review decisions, and their review counts and times in historical reports stay exactly as they were. A deactivated Supervisor still appears, marked "Inactive", in reports for periods when they were active.
* **No self-claiming:** Supervisors cannot take items from the pool. Admins cannot approve or reject: there is no escalation path in scope.

### Deciding

* Approve or reject succeeds only if the caller is the Supervisor on the **current open** assignment. A Supervisor who has been reassigned away gets an error.
* Reject requires a reason. Approve takes an optional remark. Both are stored on the decision (max 500 characters) and shown to the Owner, the Admin and the Worker's history.
* A decision records `reviewerId` and `decidedAt`, and closes the open assignment.
* Completed reviews always count for the Supervisor who made the decision, whatever reassignments happened before or after.

### Invariants (covered by tests)

* A pending submission has exactly one open `ReviewAssignment`.
* No outlet has two open Admin assignments.
* Every decision's `reviewerId` equals the `supervisorId` of the assignment that was open at decision time.
* Deactivating a Supervisor changes only their open assignments. Their closed assignments, decisions and historical metrics are unchanged.
* Submissions are append-only: a resubmission never changes or removes an earlier submission's evidence.
* A former Admin's request for an outlet that has been moved away from them is refused, even from a page that was already open.

---

## 7. Metrics (single module: `owner-dashboard/utils/compliance.ts`) [v2]

### Task compliance

| Term | Definition |
|---|---|
| **Due** | Tasks whose deadline has passed, plus tasks already approved on time before their deadline. Tasks not yet due are excluded. |
| **Approved on time** | The task's approved submission was *submitted* (`capturedAt`) at or before the deadline. Only the Worker's submission time decides "on time"; *when* the Supervisor approves never matters. "Late" means submitted after the deadline. For example, an on-time attempt that was rejected, followed by an approved resubmission after the deadline, is not on time. The trusted server timestamp will replace device time later. |
| **Compliance** | Approved on time ÷ due × 100. Shows **N/A** when nothing is due. Awaiting review, waiting for sync, rejected, late and not submitted do **not** count as approved. |
| **Overdue (flag)** | The deadline has passed, and no submission captured (`capturedAt`) before the deadline is approved or still awaiting review. A rejected task, or one resubmitted after its deadline, can be both "Rejected" and "Overdue". |

**Risk bands:** On track ≥ 85 %, Needs attention ≥ 65 %, Critical < 65 %, N/A when nothing is due.

**Kept separate from Supervisor speed.** Whether a Worker was on time depends only on the submission timestamp. Review delays are measured only by the review-performance metrics below.

One side effect follows from "awaiting review does not count as approved": an on-time submission still waiting for review lowers today's compliance until it is decided. It becomes on-time compliant as soon as it is approved, whenever that happens. A backlog is visible this way, but it never permanently counts against the Worker.

### Review performance

| Metric | Definition |
|---|---|
| **Pending (per Supervisor)** | Submissions whose open assignment points to that Supervisor. Each pending submission counts once: against one Supervisor, or against the outlet pool. |
| **Unassigned pool** | Open assignments with `supervisorId = null`, shown separately per outlet. |
| **Total reviews** | Approved + rejected decisions made by that Supervisor. |
| **Supervisor's average review time** | Mean of `decidedAt − startedAt` of the assignment open at decision time. A Supervisor's timer starts when the item reaches *them*, including after reassignment. |
| **Overdue pending review** | Now − `startedAt` of the current assignment exceeds `REVIEW_OVERDUE_THRESHOLD_MINUTES` (default **120**, in `owner-dashboard/config/reviewPolicy.ts`). Reassigning restarts the clock for the new Supervisor. Pool items use the time they entered the pool. |
| **Outlet / organisation turnaround** | `decidedAt − uploadedAt` (the original upload time, kept separately from assignment times). |

### Admin performance

* **Operational results** of the outlets they own now: compliance, overdue items, pending reviews.
* **Actions the Admin took personally,** from the activity log: SOP versions published, assignments made, users managed, reassignments.

The two are shown separately.

---

## 8. Simulated access control [v2]

* **Mock API layer.** Every service function takes the signed-in user (the *actor*) and calls `authorize(actor, action, resource)` from `services/rules/access.ts` before touching `mockDb`.
  - It refuses inactive actors.
  - It refuses roles that lack the capability.
  - It refuses outlets outside the actor's current scope.
  - It refuses IDs that belong to another scope, so changing an ID in the URL doesn't reach other users' records.

  Refusals throw `ForbiddenError` or `NotFoundError`. To avoid revealing that something exists, an out-of-scope record looks the same as a missing one.
* **Route guards** in each role layout redirect users to their own role's home page. Hiding sidebar links is *not* the protection: the service checks are.
* **Inactive accounts** are refused at mock login and on every call.
* **Worker app:** its services are scoped to the signed-in worker's id from the session, never from the URL.
* **For the backend:** all of this is a stand-in. The same checks must run server-side on every request; see §12.

---

## 9. Code organisation

### [v1] layering — unchanged in v2

```
app/ (routes only) → features/* (screens) → hooks/* (useAsync-based data hooks) → services/* (mock API) → services/mockDb.ts → data/* (seed)
```

### [v2] additions to owner-dashboard

```
config/reviewPolicy.ts            REVIEW_OVERDUE_THRESHOLD_MINUTES and other tunables
services/rules/
  access.ts                       authorize(actor, action, resource)
  outletOwnership.ts              assign / move / release, plus invariants
  reviewRotation.ts               nextReviewer(), assignOnUpload(), reassign(), returnToPool()
  sopVersioning.ts                publish creates an immutable version; checklists snapshot a version
services/                         authService, adminService, supervisorService, workerService,
                                  outletService, sopService, sopAssignmentService, reviewService,
                                  reportService, activityService
features/auth|shell|owner|admin|supervisor|reports|activity|users|sop-management|reviews
components/ui/                    + Toast, Tabs, MultiSelect, DateRangePicker, charts/*
data/                             admins, supervisors, sops, assignments, generator (mock only, clearly labelled)
tests/                            rules and permission-matrix tests (Vitest)
```

### Reuse of existing v1 code

| Existing code | Becomes |
|---|---|
| Overview screen | Owner overview |
| Outlet page | Outlet details page for Owner and Admin |
| `SopSection` / `SopTaskForm` | Basis of the SOP editor |
| `WorkersScreen` / `WorkerProfileScreen` | Admin and Supervisor worker views |
| `SubmissionInspector` | The Supervisor review panel. Approve/reject is removed from all other roles. |

The rules modules are pure TypeScript with no React, so they are directly testable and can serve as a reference spec for the backend.

### Planned dependencies

| Package | Purpose |
|---|---|
| `recharts` | Charts |
| `vitest` (dev only) | Rule and permission tests |

The worker app adds no new dependencies; IndexedDB is accessed through a small hand-written helper.

---

## 10. Worker app [v1 + v2]

### [v1] exists today

* **Camera:** in-app only (`getUserMedia`) with no gallery or file-picker fallback. A clear error appears when camera permission is denied.
* **Photo size:** downscaled to 960 px, JPEG at quality 0.6.
* **Simulated metadata:** capture time, GPS, distance and geofence result. All are labelled as device-reported.
* **Offline-first upload queue:** `features/sync/syncEngine.ts`, with no React or DOM code.
  - States: `LOCAL → QUEUED → UPLOADING → SYNCED`.
  - Retries use backoff, and the queue flushes again when the connection returns.
  - Items interrupted mid-upload return to the queue on restart.
  - A "Simulate offline" switch supports demos.

### [v2] changes

* **Navigation:** bottom navigation with Home, My Tasks, My Submissions and Profile.
* **Profile:**
  - The worker can change their photo (taken with the in-app camera) and contact number, and can use a mock "Change password".
  - Outlet, role and employee ID are read-only.
* **Storage:** move from localStorage to **IndexedDB** behind the existing `KeyValueStorage` adapter, so photos fit and survive restarts.
* **Duplicate prevention:**
  - Every submission carries a `clientSubmissionId`.
  - The mock server ignores repeats of an id it has already received.
  - The UI blocks a second submit while one is in flight or a non-rejected submission exists.
* **Inactive accounts** cannot sign in.
* **Task source:** tasks come from the outlet's daily checklist instances assigned to this worker, and are labelled with their SOP name.
* **Review outcome:** an uploaded submission is never approved automatically. The worker sees "Awaiting review" until a Supervisor decides, then the decision, reviewer, date and any rejection reason.

---

## 11. Mock data plan [v2]

Everything below lives in `data/` and is labelled as mock.

| Data | Plan |
|---|---|
| Outlets | 20 (existing) |
| Admins | 5 with no overlapping outlets. One outlet was moved between Admins 10 days ago, to show preserved history. One outlet is unassigned. One Admin is inactive and owns no outlets. |
| Supervisors | About 38, normally 2 per outlet; some cover two outlets, a few are inactive. One outlet has had no active Supervisor since yesterday, so its pool fills up. |
| Workers | 300, 15 per outlet (existing), now with status, contact details, join date and last-active time. A few are inactive. |
| SOPs | About 10 templates across categories (Kitchen Opening, Front of House, Food Safety, Cash Closing, Kitchen Closing), with version histories. Assignments cover multiple outlets each. |
| History | 60 days of deterministic history. Submissions are processed per outlet **in upload order through the round-robin**, carrying the pointer across days, so counts match the real rule. A few Admin reassignments and one Supervisor deactivation are included. |
| "Now" | Fixed at the start of each session, so numbers stay stable while navigating. |

---

## 12. Backend endpoints required later (not built)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout`, `POST /auth/change-password`, `GET /me` |
| Admins (Owner) | `GET/POST /admins`, `PATCH /admins/:id`, `POST /admins/:id/status`, `PUT /outlets/:id/admin` (move / release, transactional), `GET /outlets/:id/admin-history` |
| Users (Admin) | `GET/POST /workers`, `PATCH /workers/:id`, `POST /workers/:id/transfer`, `POST /workers/:id/status`, `GET/POST /supervisors`, `PATCH /supervisors/:id`, `POST /supervisors/:id/status`, `POST/DELETE /supervisors/:id/outlets/:outletId` |
| SOPs | `GET/POST /sops`, `PATCH /sops/:id` (details), `PUT /sops/:id/draft`, `DELETE /sops/:id/draft`, `POST /sops/:id/publish`, `POST /sops/:id/archive`, `POST /sops/:id/restore`, `DELETE /sops/:id` (never published only), `GET /sops/:id/versions`, `GET/POST /sop-assignments`, `POST /sop-assignments/:id/end` (splits shared records), `POST /sop-assignments/:id/upgrade` |
| Checklists | Scheduled daily checklist generation, `GET /checklists?outletId&date`, `GET /me/tasks` |
| Submissions | `POST /submissions` (multipart, idempotent on `clientSubmissionId`; assigns the reviewer server-side), `GET /submissions?…` |
| Reviews | `GET /me/review-queue`, `GET /me/review-history`, `GET /submissions/:id` (evidence, attempts, assignment history, allowed actions), `POST /submissions/:id/approve` (optional remark), `POST /submissions/:id/reject`, `GET /review-board` (Admin), `POST /review-assignments/reassign` (with expected-assignee check), `GET /outlets/:id/review-pool` |
| Reports | `GET /reports/{compliance,outlets,admins,supervisors,workers,sops}?from&to&outletIds`, CSV export |
| Activity | `GET /activity?…` |

Every endpoint must authorise role, active status and outlet scope server-side (§8).

---

## 13. Decision log

| # | Decision |
|---|---|
| D1 | Each outlet is owned by at most one Admin at a time. Reassignment is a move; access follows the open record only; history stays with the outlet. Only the Owner assigns outlets. |
| D2 | Reviews are assigned at upload time by a per-outlet round-robin across active Supervisors assigned to that outlet, falling back to an outlet-level unassigned pool. |
| D3 | Admins can manually reassign pending items, with a concurrency guard. Assignment history is kept, and decisions count for the Supervisor who actually made them. |
| D4 | Resubmissions go through the rotation as new submissions, not back to the rejecting Supervisor. The full earlier context is shown to the next reviewer. |
| D5 | The overdue-review threshold is one central constant (default 120 min). It is measured from the current assignment's start; the original upload time is kept for turnaround. |
| D6 | Compliance = approved on time ÷ due; overdue is a flag, not a status. |
| D7 | Daily checklists exist per outlet, per SOP assignment, per date. Tasks are assigned to individual workers, and published SOP versions are immutable. |
| D8 | Frontend only: all rules are simulated in centralised mock data and services, with no backend, database or real authentication. |
| D9 | Supervisors cannot claim items from the pool. Admins cannot approve or reject: there is no escalation path in scope. |
| D10 | Deactivating an Admin who still owns outlets is blocked until those outlets are moved or released. A deactivated or removed Supervisor's pending items return to the pool; their completed reviews keep their attribution. |
| D11 | Access is re-checked on every request and action. Ownership changes are announced to pages that are already open, which then lose access immediately. |
| D12 | Submissions and their evidence are append-only; resubmissions link to the previous attempt. |
| D13 | The SOP library is shared: every Admin can read every template and assign published ones to outlets they own. Only the creator (`createdBy`) edits, drafts, publishes, archives or deletes a template. Delete is allowed only for a template that was never published; otherwise archive, which blocks new assignments but leaves existing ones running. |
| D14 | An assignment pins one version. "Move to latest version" ends the actor's outlets today and starts a new assignment at the latest version tomorrow. Ending an assignment that also covers another Admin's outlets splits it: the original record ends today, and a copy for the other outlets continues from tomorrow unchanged. Assignments can't start in the past or overlap for the same SOP and outlet. |
| D15 | An Admin may (de)activate a Supervisor only if every outlet the Supervisor currently works at is theirs (`SHARED_SUPERVISOR`). Otherwise they remove the Supervisor from their own outlets. Editing contact details is allowed for any Admin the Supervisor works for. |

---

## 14. Delivery phases

The project pauses for review after Phases 3, 5 and 7.

| Phase | Content |
|---|---|
| 2 | Data model, rule modules, mock login and session, role layouts, shared shell, mock-data rebuild |
| 3 | Owner: overview with charts, outlets, Admin management (exclusive outlet picker, ownership timeline), read-only Supervisor pages |
| 4 | Admin: overview, SOP management and versioning, SOP assignments, outlet management, user management, Supervisor performance page, unassigned pool and reassignment |
| 5 | Supervisor: overview, review queue (own assignments only), daily checklists, workers, history, reports |
| 6 | Worker app: Home, My Tasks, My Submissions, Profile, inactive-account handling |
| 7 | Reports and CSV export, activity logs, toasts, IndexedDB storage, duplicate-submission prevention |
| 8 | Typecheck, build, Vitest rule and permission tests, and a click-through of every role in the browser |

**Added in the Admin + Supervisor batch (Phases 4–5).**

* **Commands:**
  - SOP templates: `CREATE_SOP`, `UPDATE_SOP`, `SAVE_SOP_DRAFT`, `DISCARD_SOP_DRAFT`, `DELETE_SOP`, `ARCHIVE_SOP`, `RESTORE_SOP` (gate `sops.manage`, then the creator check);
  - assignments: `END_SOP_ASSIGNMENT` and `UPGRADE_SOP_ASSIGNMENT` (gate `sops.assign`);
  - Workers: `CREATE_WORKER`, `UPDATE_WORKER`, `TRANSFER_WORKER`, `SET_WORKER_STATUS` (gate `workers.manage`, scoped to the outlet or Worker);
  - Supervisors: `CREATE_SUPERVISOR` and `UPDATE_SUPERVISOR` (gate `supervisors.manage`).

  The caller generates ids, so journal replay stays deterministic.
* **Rule modules:** `services/rules/sopLibrary.ts` and `services/rules/workers.ts`. `assignSop` now refuses backdated starts (`BAD_START`), empty days and overlapping live assignments (`ALREADY_ASSIGNED`). `publishSop` is creator-only.
* **Services:** `sopLibraryService`, `userService`, `reviewQueueService` and `activityService`.
  - `reportService.getOverview` and `getComplianceReport` take an optional `outletId`, checked against the caller's scope.
  - `getSubmissionDetail` returns `canDecide` and `canReassign`. The UI shows actions only from these, and the command re-checks them.
* **Shared screens:** the Owner overview, outlet list, outlet detail and Supervisor pages are reused by Admins through `features/org/useOrgLinks.ts`. Links and Owner-only parts follow the signed-in role. The Supervisor page has `owner | admin | self` modes.
* **Nav and placeholders:**
  - `/admin/reviews` is a new nav item (`reviews.reassign`).
  - The Supervisor "Reports" nav item is now "My Performance".
  - Still placeholders: Supervisor Checklists, `/supervisor/workers/[workerId]`, and every Profile page.

**Added in Phase 3.**

* Commands `CREATE_ADMIN` and `UPDATE_ADMIN`. Both are Owner-only and go through `admins.manage`.
* `ASSIGN_OUTLETS` now takes `expectedHolders`, the holders the Owner saw when confirming. If an outlet changed hands in the meantime, the move is refused with `STALE_OWNERSHIP` and nothing is written.
* Read-model facts live in `services/rules/metrics.ts`. The pure formulas live in `utils/compliance.ts`: `evaluateTask` and `ComplianceStats`. The DTOs that services return are built in `services/internal/orgViews.ts`.

After each phase, the report lists:

* files created, modified and removed;
* what works on mock data only;
* backend endpoints still required;
* build and test results.
