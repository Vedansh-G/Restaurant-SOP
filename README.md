# Restaurant SOP Compliance — Frontend

Two frontend-only apps that demonstrate the full daily-SOP workflow with mock data.
There is **no backend, database or real authentication**. Every data call goes through a
`services/` module that currently resolves against mock data, so a REST API can replace it later
without rewriting the UI.

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for routes, component structure, data model, state
management, and how photo capture and the offline sync simulation work.

| App | Stack | Dev URL |
|---|---|---|
| [`worker-app/`](worker-app) | React + Vite + TypeScript + Tailwind v4 + React Router + Lucide | http://localhost:5180 |
| [`owner-dashboard/`](owner-dashboard) | Next.js (App Router) + TypeScript + Tailwind v4 + Lucide | http://localhost:3100 |

## Running

```bash
cd worker-app && npm install && npm run dev
cd owner-dashboard && npm install && npm run dev
```

`npm run build` type-checks and builds each app.

## Worker app

Demo accounts (password `1234`):

| Employee ID | Name | Outlet | Shift |
|---|---|---|---|
| EMP-1001 | Rahul Sharma | Spice Route – Bandra West | Full day (both checklists) |
| EMP-1063 | Priya Nair | Tandoor Tales – Koramangala | Morning (Start of Day) |
| EMP-1127 | Imran Qureshi | Biryani Junction – Banjara Hills | Evening (End of Day) |

Each account starts with one approved, one pending-review and one rejected task, so every
status is visible immediately.

**Camera.** Photos can only be taken with the in-app camera (`getUserMedia`). There is no file
picker or gallery fallback. Browsers only allow the camera on `https://` or `localhost`. To test
on a phone over Wi-Fi, serve the dev server over HTTPS (for example with a tunnel) or use
Chrome's "Insecure origins treated as secure" flag for your LAN address. Otherwise the app shows
the "Camera needs a secure connection" error on purpose.

**Offline.** Open the menu (☰), then turn on **Simulate offline**. New submissions are saved on the
device as *Waiting for Sync*, the header shows how many are waiting, and they survive a page
refresh. Turn it off (or regain real connectivity) and they upload automatically.

**Simulated values.** GPS, distance and the geofence result are simulated and labelled that way
in the UI. Real enforcement, along with trusted timestamps, belongs to the backend.

## Owner dashboard

* **Overview**: summary cards, plus the outlet performance table with search, date, outlet and
  compliance-status filters and a sort option. Click a row to open that outlet.
* **Outlet**: header stats, the **Workers** button, and Start of Day / End of Day SOP template
  management (add, edit, delete with confirmation, photo-required flag, deadline). Each edit
  creates a new template version. Checklists that were already generated are not changed.
* **Workers**: search and status filter. Click a worker to open their profile.
* **Worker profile**: progress, plus each task's status, submission time and review. Click a
  submitted task to inspect its photo, metadata and attempt history, and to approve or reject
  it with a reason.

Metric definitions live in `owner-dashboard/utils/compliance.ts`:

* **Compliance** = tasks done (submitted and not rejected) ÷ tasks due so far.
  On track ≥ 85%, Needs attention ≥ 65%, otherwise Critical.
* **Completed** = approved.
* **Overdue** = deadline passed and nothing submitted.

SOP edits and review decisions are kept in `localStorage`. To reset them, clear the site data
for `localhost:3100`.

## Known limits (by design, for now)

* The two apps keep separate mock state. A photo taken in the worker app does not appear in the
  dashboard until a shared backend exists.
* "Waiting for sync" in the dashboard assumes the phone sends a small "captured" signal before the
  photo uploads. That is a backend design decision still to be made.
* Approve and reject in the worker profile were added so the rejection-reason flow has a source.
