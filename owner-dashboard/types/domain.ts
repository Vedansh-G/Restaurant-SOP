// Domain model for the owner dashboard. Mirrors worker-app/src/types/domain.ts and the future REST API.

export type ChecklistType = 'START_OF_DAY' | 'END_OF_DAY';
export type Shift = 'MORNING' | 'EVENING' | 'FULL_DAY';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Outlet {
  id: string;
  name: string;
  area: string;
  city: string;
  address: string;
  location: GeoPoint;
  geofenceRadiusM: number;
  managerName: string;
}

export interface Worker {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  phone: string;
  outletId: string;
  shift: Shift;
  role: string;
}

export interface SopTemplateTask {
  id: string;
  title: string;
  description: string;
  instructions: string[];
  photoRequired: boolean;
  /** Local time "HH:mm". */
  deadline: string;
}

export interface SopTemplate {
  outletId: string;
  type: ChecklistType;
  version: number;
  updatedAt: string;
  updatedBy: string;
  tasks: SopTemplateTask[];
}

export type GeofenceResult = 'INSIDE' | 'OUTSIDE' | 'UNKNOWN';

export interface CaptureLocation {
  gps: GeoPoint;
  accuracyM: number;
  distanceFromOutletM: number;
  geofence: GeofenceResult;
}

export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Review {
  status: ReviewStatus;
  reviewerName?: string;
  reviewedAt?: string;
  reason?: string;
}

export interface Submission {
  id: string;
  attempt: number;
  photoUri?: string;
  capturedAt: string;
  /** Missing while the photo is still on the worker's phone. */
  uploadedAt?: string;
  location?: CaptureLocation;
  /** Device reported it captured this but the photo hasn't uploaded yet. */
  awaitingSync: boolean;
  review: Review;
}

export interface ChecklistTask {
  id: string;
  templateTaskId: string;
  title: string;
  description: string;
  photoRequired: boolean;
  deadline: string;
  submissions: Submission[];
}

export interface DailyChecklist {
  id: string;
  workerId: string;
  outletId: string;
  date: string; // YYYY-MM-DD
  type: ChecklistType;
  /** Template version this checklist was generated from — template edits don't rewrite it. */
  templateVersion: number;
  tasks: ChecklistTask[];
}

/** Derived from submissions + deadline. Never stored. */
export type TaskStatus =
  | 'NOT_STARTED'
  | 'OVERDUE'
  | 'AWAITING_SYNC'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED';

export interface TaskStats {
  total: number;
  /** Deadline passed, or submitted early. */
  due: number;
  approved: number;
  /** Not yet due, awaiting sync or awaiting review. */
  pending: number;
  pendingReview: number;
  awaitingSync: number;
  rejected: number;
  overdue: number;
  /** Done (submitted, not rejected) ÷ tasks due so far (0–100). Null when nothing is due yet. */
  compliance: number | null;
  /** Submitted and not rejected ÷ total (0–100). Used for worker progress. */
  progress: number;
}

export type ComplianceLevel = 'ON_TRACK' | 'NEEDS_ATTENTION' | 'CRITICAL' | 'NO_DATA';

export interface OutletSummary {
  outlet: Outlet;
  workerCount: number;
  stats: TaskStats;
  level: ComplianceLevel;
}

export type WorkerStanding = 'ON_TRACK' | 'BEHIND' | 'HAS_REJECTIONS';

export interface WorkerSummary {
  worker: Worker;
  stats: TaskStats;
  standing: WorkerStanding;
}

export interface WorkerDetail {
  worker: Worker;
  outlet: Outlet;
  checklists: DailyChecklist[];
  stats: TaskStats;
  byType: Partial<Record<ChecklistType, TaskStats>>;
}
