// Domain model for the worker app. Mirrors owner-dashboard/types/model.ts and the future REST API.
import type { AccountStatus } from './roles';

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
}

/** Matches WorkerUser in the management app (ARCHITECTURE.md §4). */
export interface Worker {
  id: string;
  role: 'WORKER';
  status: AccountStatus;
  employeeId: string;
  name: string;
  email: string;
  outletId: string;
  shift: Shift;
  /** e.g. "Kitchen Staff". */
  jobTitle: string;
}

export interface Session {
  worker: Worker;
  outlet: Outlet;
  token: string;
  signedInAt: string;
}

export type GeofenceResult = 'INSIDE' | 'OUTSIDE' | 'UNKNOWN';

export interface CaptureLocation {
  gps: GeoPoint;
  accuracyM: number;
  distanceFromOutletM: number;
  geofence: GeofenceResult;
  /** Always true in this build: values come from a simulation, not a trusted source. */
  simulated: boolean;
}

/** Where a submission is in its journey from phone to server. */
export type SyncState = 'LOCAL' | 'QUEUED' | 'UPLOADING' | 'SYNCED';

export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Review {
  status: ReviewStatus;
  reviewerName?: string;
  reviewedAt?: string;
  reason?: string;
}

export interface Submission {
  id: string;
  taskId: string;
  attempt: number;
  /** JPEG data URL captured by the in-app camera. Absent when photo proof isn't required. */
  photoUri?: string;
  capturedAt: string;
  uploadedAt?: string;
  location?: CaptureLocation;
  syncState: SyncState;
  review: Review;
}

export interface ChecklistTask {
  id: string;
  templateTaskId: string;
  title: string;
  description: string;
  instructions: string[];
  photoRequired: boolean;
  /** Local time "HH:mm" by which the task should be done. */
  deadline: string;
  submissions: Submission[];
}

export interface DailyChecklist {
  id: string;
  workerId: string;
  outletId: string;
  date: string; // YYYY-MM-DD
  type: ChecklistType;
  templateVersion: number;
  tasks: ChecklistTask[];
}

/** Derived from the latest submission. Never stored. */
export type TaskStatus =
  | 'NOT_STARTED'
  | 'PHOTO_CAPTURED'
  | 'WAITING_FOR_SYNC'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED';

/** What the camera hands back to the checklist. */
export interface CaptureResult {
  photoUri: string;
  capturedAt: string;
  location: CaptureLocation;
}
