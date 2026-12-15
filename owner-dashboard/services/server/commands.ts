import type { Decision, SopTaskDefinition } from '@/types/model';
import {
  archiveSop,
  createSop,
  deleteSop,
  discardSopDraft,
  endSopAssignment,
  restoreSop,
  saveSopDraft,
  updateSopDetails,
  upgradeSopAssignment,
  type SopDetailsInput,
} from '../rules/sopLibrary';
import { createWorker, setWorkerStatus, transferWorker, updateWorker, type WorkerInput } from '../rules/workers';
import { authorize, type Capability, type Resource } from '../rules/access';
import { createAdmin, updateAdmin, type AdminProfileInput } from '../rules/admins';
import { assignOutletsToAdmin, releaseOutlet, setAdminStatus } from '../rules/outletOwnership';
import { updateOwnProfile } from '../rules/profiles';
import { decideReview, reassignReviews, type ReassignItem } from '../rules/reviewRotation';
import { assignSop, publishSop } from '../rules/sopVersioning';
import { addSupervisorToOutlet, createSupervisor, removeSupervisorFromOutlet, setSupervisorStatus, updateSupervisor, type SupervisorInput } from '../rules/supervisors';
import type { OrgState } from '../rules/state';

/**
 * Every state-changing action the management app can request. Each one maps to a future
 * POST/PATCH endpoint (ARCHITECTURE.md §12). The mock server journals them so they survive
 * reloads and reach other tabs.
 */
export type Command =
  | { type: 'CREATE_ADMIN'; adminId: string; input: AdminProfileInput }
  | { type: 'UPDATE_ADMIN'; adminId: string; input: AdminProfileInput }
  | { type: 'UPDATE_OWN_PROFILE'; input: AdminProfileInput }
  | { type: 'ASSIGN_OUTLETS'; adminId: string; outletIds: string[]; expectedHolders?: Record<string, string | null> }
  | { type: 'RELEASE_OUTLET'; outletId: string }
  | { type: 'SET_ADMIN_STATUS'; adminId: string; active: boolean }
  | { type: 'SET_SUPERVISOR_STATUS'; supervisorId: string; active: boolean }
  | { type: 'ADD_SUPERVISOR_TO_OUTLET'; supervisorId: string; outletId: string }
  | { type: 'REMOVE_SUPERVISOR_FROM_OUTLET'; supervisorId: string; outletId: string }
  | { type: 'REASSIGN_REVIEWS'; items: ReassignItem[]; toSupervisorId: string | null; note?: string }
  | { type: 'DECIDE_REVIEW'; submissionId: string; decision: Decision; reason?: string }
  | { type: 'PUBLISH_SOP'; sopId: string }
  | { type: 'ASSIGN_SOP'; sopId: string; outletIds: string[]; effectiveFrom: string; applicableDays?: number[]; frequency?: 'DAILY' | 'WEEKLY' }
  | { type: 'CREATE_SOP'; sopId: string; input: SopDetailsInput }
  | { type: 'UPDATE_SOP'; sopId: string; input: SopDetailsInput }
  | { type: 'SAVE_SOP_DRAFT'; sopId: string; tasks: SopTaskDefinition[] }
  | { type: 'DISCARD_SOP_DRAFT'; sopId: string }
  | { type: 'DELETE_SOP'; sopId: string }
  | { type: 'ARCHIVE_SOP'; sopId: string }
  | { type: 'RESTORE_SOP'; sopId: string }
  | { type: 'END_SOP_ASSIGNMENT'; assignmentId: string; outletIds?: string[] }
  | { type: 'UPGRADE_SOP_ASSIGNMENT'; assignmentId: string }
  | { type: 'CREATE_WORKER'; workerId: string; outletId: string; input: WorkerInput }
  | { type: 'UPDATE_WORKER'; workerId: string; input: WorkerInput }
  | { type: 'TRANSFER_WORKER'; workerId: string; toOutletId: string }
  | { type: 'SET_WORKER_STATUS'; workerId: string; active: boolean }
  | { type: 'CREATE_SUPERVISOR'; supervisorId: string; outletIds: string[]; input: SupervisorInput }
  | { type: 'UPDATE_SUPERVISOR'; supervisorId: string; input: SupervisorInput };

/** The capability and resource each command is authorised against, before its rule runs. */
function gate(cmd: Command): [Capability, Resource] {
  switch (cmd.type) {
    case 'CREATE_ADMIN':
      return ['admins.manage', {}];
    case 'UPDATE_ADMIN':
      return ['admins.manage', { userId: cmd.adminId }];
    case 'UPDATE_OWN_PROFILE':
      return ['profile.edit', {}];
    case 'ASSIGN_OUTLETS':
      return ['outlets.assignAdmin', { userId: cmd.adminId }];
    case 'RELEASE_OUTLET':
      return ['outlets.assignAdmin', { outletId: cmd.outletId }];
    case 'SET_ADMIN_STATUS':
      return ['admins.manage', { userId: cmd.adminId }];
    case 'SET_SUPERVISOR_STATUS':
      return ['supervisors.manage', {}];
    case 'ADD_SUPERVISOR_TO_OUTLET':
    case 'REMOVE_SUPERVISOR_FROM_OUTLET':
      return ['supervisors.manage', { outletId: cmd.outletId }];
    case 'REASSIGN_REVIEWS':
      return ['reviews.reassign', {}];
    case 'DECIDE_REVIEW':
      return ['reviews.decide', { submissionId: cmd.submissionId }];
    case 'PUBLISH_SOP':
      return ['sops.manage', {}];
    case 'ASSIGN_SOP':
      return ['sops.assign', { outletIds: cmd.outletIds }];
    case 'CREATE_SOP':
    case 'UPDATE_SOP':
    case 'SAVE_SOP_DRAFT':
    case 'DISCARD_SOP_DRAFT':
    case 'DELETE_SOP':
    case 'ARCHIVE_SOP':
    case 'RESTORE_SOP':
      return ['sops.manage', {}];
    case 'END_SOP_ASSIGNMENT':
    case 'UPGRADE_SOP_ASSIGNMENT':
      return ['sops.assign', cmd.type === 'END_SOP_ASSIGNMENT' && cmd.outletIds ? { outletIds: cmd.outletIds } : {}];
    case 'CREATE_WORKER':
      return ['workers.manage', { outletId: cmd.outletId }];
    case 'UPDATE_WORKER':
    case 'SET_WORKER_STATUS':
      return ['workers.manage', { userId: cmd.workerId }];
    case 'TRANSFER_WORKER':
      return ['workers.manage', { outletId: cmd.toOutletId }];
    case 'CREATE_SUPERVISOR':
      return ['supervisors.manage', { outletIds: cmd.outletIds }];
    case 'UPDATE_SUPERVISOR':
      return ['supervisors.manage', { userId: cmd.supervisorId }];
  }
}

/** Authorise, then apply through the business rules. Throws without changing state on failure. */
export function applyCommand(state: OrgState, actorId: string, cmd: Command, at: string): void {
  const [cap, resource] = gate(cmd);
  const actor = authorize(state, actorId, cap, resource, at);
  switch (cmd.type) {
    case 'CREATE_ADMIN':
      createAdmin(state, { actor, adminId: cmd.adminId, input: cmd.input, at });
      return;
    case 'UPDATE_ADMIN':
      updateAdmin(state, { actor, adminId: cmd.adminId, input: cmd.input, at });
      return;
    case 'UPDATE_OWN_PROFILE':
      updateOwnProfile(state, { actor, input: cmd.input });
      return;
    case 'ASSIGN_OUTLETS':
      assignOutletsToAdmin(state, { actor, adminId: cmd.adminId, outletIds: cmd.outletIds, expectedHolders: cmd.expectedHolders, at });
      return;
    case 'RELEASE_OUTLET':
      releaseOutlet(state, { actor, outletId: cmd.outletId, at });
      return;
    case 'SET_ADMIN_STATUS':
      setAdminStatus(state, { actor, adminId: cmd.adminId, active: cmd.active, at });
      return;
    case 'SET_SUPERVISOR_STATUS':
      setSupervisorStatus(state, { actor, supervisorId: cmd.supervisorId, active: cmd.active, at });
      return;
    case 'ADD_SUPERVISOR_TO_OUTLET':
      addSupervisorToOutlet(state, { actor, supervisorId: cmd.supervisorId, outletId: cmd.outletId, at });
      return;
    case 'REMOVE_SUPERVISOR_FROM_OUTLET':
      removeSupervisorFromOutlet(state, { actor, supervisorId: cmd.supervisorId, outletId: cmd.outletId, at });
      return;
    case 'REASSIGN_REVIEWS':
      reassignReviews(state, { actor, items: cmd.items, toSupervisorId: cmd.toSupervisorId, note: cmd.note, at });
      return;
    case 'DECIDE_REVIEW':
      decideReview(state, { actor, submissionId: cmd.submissionId, decision: cmd.decision, reason: cmd.reason, at });
      return;
    case 'PUBLISH_SOP':
      publishSop(state, { actor, sopId: cmd.sopId, at });
      return;
    case 'ASSIGN_SOP':
      assignSop(state, { actor, ...cmd, at });
      return;
    case 'CREATE_SOP':
      createSop(state, { actor, sopId: cmd.sopId, input: cmd.input, at });
      return;
    case 'UPDATE_SOP':
      updateSopDetails(state, { actor, sopId: cmd.sopId, input: cmd.input, at });
      return;
    case 'SAVE_SOP_DRAFT':
      saveSopDraft(state, { actor, sopId: cmd.sopId, tasks: cmd.tasks, at });
      return;
    case 'DISCARD_SOP_DRAFT':
      discardSopDraft(state, { actor, sopId: cmd.sopId, at });
      return;
    case 'DELETE_SOP':
      deleteSop(state, { actor, sopId: cmd.sopId, at });
      return;
    case 'ARCHIVE_SOP':
      archiveSop(state, { actor, sopId: cmd.sopId, at });
      return;
    case 'RESTORE_SOP':
      restoreSop(state, { actor, sopId: cmd.sopId, at });
      return;
    case 'END_SOP_ASSIGNMENT':
      endSopAssignment(state, { actor, assignmentId: cmd.assignmentId, outletIds: cmd.outletIds, at });
      return;
    case 'UPGRADE_SOP_ASSIGNMENT':
      upgradeSopAssignment(state, { actor, assignmentId: cmd.assignmentId, at });
      return;
    case 'CREATE_WORKER':
      createWorker(state, { actor, workerId: cmd.workerId, outletId: cmd.outletId, input: cmd.input, at });
      return;
    case 'UPDATE_WORKER':
      updateWorker(state, { actor, workerId: cmd.workerId, input: cmd.input, at });
      return;
    case 'TRANSFER_WORKER':
      transferWorker(state, { actor, workerId: cmd.workerId, toOutletId: cmd.toOutletId, at });
      return;
    case 'SET_WORKER_STATUS':
      setWorkerStatus(state, { actor, workerId: cmd.workerId, active: cmd.active, at });
      return;
    case 'CREATE_SUPERVISOR':
      createSupervisor(state, { actor, supervisorId: cmd.supervisorId, outletIds: cmd.outletIds, input: cmd.input, at });
      return;
    case 'UPDATE_SUPERVISOR':
      updateSupervisor(state, { actor, supervisorId: cmd.supervisorId, input: cmd.input, at });
      return;
  }
}
