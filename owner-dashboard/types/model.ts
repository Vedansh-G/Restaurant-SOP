import type { AccountStatus, Role } from './roles';

/**
 * v2 domain model (ARCHITECTURE.md §4). Shapes mirror the future REST API.
 * `types/domain.ts` holds the v1 model still used by legacy screens until they are migrated.
 */

export type ISODateTime = string;
/** YYYY-MM-DD in outlet local time. */
export type DateKey = string;

// ---------- people ----------

export interface UserBase {
  id: string;
  role: Role;
  name: string;
  email: string;
  phone: string;
  avatarUri?: string;
  status: AccountStatus;
  createdAt: ISODateTime;
  /** Set when status became INACTIVE. Used to know who was active at a past moment. */
  deactivatedAt: ISODateTime | null;
  lastActiveAt: ISODateTime | null;
}

export interface OwnerUser extends UserBase {
  role: 'OWNER';
}

/** An Admin's outlets are never stored here — they come from open OutletAdminAssignment records. */
export interface AdminUser extends UserBase {
  role: 'ADMIN';
}

/** A Supervisor's outlets come from open SupervisorOutlet records. */
export interface SupervisorUser extends UserBase {
  role: 'SUPERVISOR';
}

export type Shift = 'MORNING' | 'EVENING' | 'FULL_DAY';

export interface WorkerUser extends UserBase {
  role: 'WORKER';
  employeeId: string;
  outletId: string;
  shift: Shift;
  jobTitle: string;
  joinedAt: ISODateTime;
}

export type User = OwnerUser | AdminUser | SupervisorUser | WorkerUser;

// ---------- outlets & relationships ----------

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

export type OwnershipEndReason = 'REASSIGNED' | 'RELEASED';

/** Exclusive Admin ownership with history. The record with endedAt = null is the current owner. */
export interface OutletAdminAssignment {
  id: string;
  outletId: string;
  adminId: string;
  startedAt: ISODateTime;
  endedAt: ISODateTime | null;
  /** Owner who made the assignment. */
  assignedBy: string;
  endReason?: OwnershipEndReason;
}

/** A Supervisor working at an outlet. until = null while current. */
export interface SupervisorOutlet {
  id: string;
  supervisorId: string;
  outletId: string;
  since: ISODateTime;
  until: ISODateTime | null;
}

// ---------- SOPs: template → version → assignment → daily checklist ----------

export type ChecklistType = 'START_OF_DAY' | 'END_OF_DAY';
export type SopStatus = 'DRAFT' | 'PUBLISHED' | 'INACTIVE';

export interface SopTaskDefinition {
  id: string;
  order: number;
  title: string;
  description: string;
  instructions: string[];
  photoRequired: boolean;
  mandatory: boolean;
  /** Local time "HH:mm". */
  deadline: string;
}

export interface SopTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  checklistType: ChecklistType;
  status: SopStatus;
  /** Latest published version, null if never published. */
  currentVersion: number | null;
  /** Unpublished edits. Publishing turns these into a new immutable version. */
  draftTasks: SopTaskDefinition[] | null;
  createdBy: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** Immutable once published. */
export interface SopVersion {
  id: string;
  sopId: string;
  version: number;
  publishedAt: ISODateTime;
  publishedBy: string;
  tasks: SopTaskDefinition[];
}

export interface SopAssignment {
  id: string;
  sopId: string;
  sopVersion: number;
  outletIds: string[];
  effectiveFrom: DateKey;
  effectiveTo: DateKey | null;
  frequency: 'DAILY' | 'WEEKLY';
  /** 0 = Sunday … 6 = Saturday. */
  applicableDays: number[];
  deadlineOverrides?: Record<string, string>;
  active: boolean;
  createdBy: string;
  createdAt: ISODateTime;
}

/** One per outlet, per SOP assignment, per date. A snapshot — later SOP edits never change it. */
export interface DailyChecklist {
  id: string;
  outletId: string;
  date: DateKey;
  sopAssignmentId: string;
  sopId: string;
  sopName: string;
  sopVersion: number;
  checklistType: ChecklistType;
  taskIds: string[];
}

export interface TaskInstance {
  id: string;
  checklistId: string;
  outletId: string;
  date: DateKey;
  sopId: string;
  sopName: string;
  checklistType: ChecklistType;
  taskDefinitionId: string;
  title: string;
  description: string;
  instructions: string[];
  photoRequired: boolean;
  mandatory: boolean;
  deadline: ISODateTime;
  assignedWorkerId: string;
}

// ---------- evidence & reviews ----------

export type GeofenceResult = 'INSIDE' | 'OUTSIDE' | 'UNKNOWN';

export interface CaptureLocation {
  gps: GeoPoint;
  accuracyM: number;
  distanceFromOutletM: number;
  geofence: GeofenceResult;
}

/** Append-only: evidence fields never change once stored (ARCHITECTURE.md §6). */
export interface Submission {
  id: string;
  taskInstanceId: string;
  outletId: string;
  workerId: string;
  attempt: number;
  /** Idempotency key generated on the phone. */
  clientSubmissionId: string;
  previousSubmissionId: string | null;
  photoUri?: string;
  capturedAt: ISODateTime;
  /** Server receipt time. Null while the photo is still on the phone. Set once. */
  uploadedAt: ISODateTime | null;
  location?: CaptureLocation;
}

export type ReviewAssignmentReason =
  | 'ROUND_ROBIN'
  | 'NO_ACTIVE_SUPERVISOR'
  | 'ADMIN_REASSIGNED'
  | 'SUPERVISOR_DEACTIVATED'
  | 'SUPERVISOR_REMOVED_FROM_OUTLET';

/** Who a submission is with. A pending submission has exactly one open record. */
export interface ReviewAssignment {
  id: string;
  submissionId: string;
  outletId: string;
  /** null = the outlet's unassigned pool. */
  supervisorId: string | null;
  startedAt: ISODateTime;
  endedAt: ISODateTime | null;
  reason: ReviewAssignmentReason;
  /** 'SYSTEM' or the Admin's user id. */
  assignedBy: string;
  note?: string;
}

export type Decision = 'APPROVED' | 'REJECTED';

export interface ReviewDecision {
  id: string;
  submissionId: string;
  reviewerId: string;
  decision: Decision;
  reason?: string;
  decidedAt: ISODateTime;
}

// ---------- audit ----------

export type ActivityAction =
  | 'OUTLET_ASSIGNED'
  | 'OUTLET_MOVED'
  | 'OUTLET_RELEASED'
  | 'ADMIN_CREATED'
  | 'ADMIN_UPDATED'
  | 'ADMIN_ACTIVATED'
  | 'ADMIN_DEACTIVATED'
  | 'SUPERVISOR_ACTIVATED'
  | 'SUPERVISOR_DEACTIVATED'
  | 'SUPERVISOR_ADDED_TO_OUTLET'
  | 'SUPERVISOR_REMOVED_FROM_OUTLET'
  | 'SUPERVISOR_CREATED'
  | 'SUPERVISOR_UPDATED'
  | 'WORKER_CREATED'
  | 'WORKER_UPDATED'
  | 'WORKER_TRANSFERRED'
  | 'WORKER_ACTIVATED'
  | 'WORKER_DEACTIVATED'
  | 'SOP_CREATED'
  | 'SOP_UPDATED'
  | 'SOP_PUBLISHED'
  | 'SOP_ARCHIVED'
  | 'SOP_RESTORED'
  | 'SOP_DELETED'
  | 'SOP_ASSIGNED'
  | 'SOP_UNASSIGNED'
  | 'REVIEWS_REASSIGNED'
  | 'SUBMISSION_APPROVED'
  | 'SUBMISSION_REJECTED';

export interface ActivityLogEntry {
  id: string;
  at: ISODateTime;
  actorId: string;
  actorRole: Role | 'SYSTEM';
  action: ActivityAction;
  outletId?: string;
  targetType: 'OUTLET' | 'ADMIN' | 'SUPERVISOR' | 'WORKER' | 'SOP' | 'SUBMISSION';
  targetId: string;
  summary: string;
}
