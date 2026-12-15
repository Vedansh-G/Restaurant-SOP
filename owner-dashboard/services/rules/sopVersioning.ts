import type { SopAssignment, SopTaskDefinition, SopVersion, User } from '@/types/model';
import { dateKey } from '@/utils/date';
import { adminOutletIds } from './access';
import { logActivity } from './activity';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './errors';
import { nextId, type OrgState } from './state';

/**
 * SOP versioning (ARCHITECTURE.md §4, decision D5). Published versions are immutable;
 * an assignment pins a version, and daily checklists snapshot it, so edits never rewrite history.
 */

export function versionsOf(state: OrgState, sopId: string): SopVersion[] {
  return state.sopVersions.filter((v) => v.sopId === sopId).sort((a, b) => a.version - b.version);
}

export function getVersion(state: OrgState, sopId: string, version: number): SopVersion {
  const v = state.sopVersions.find((x) => x.sopId === sopId && x.version === version);
  if (!v) throw new NotFoundError('SOP version');
  return v;
}

function assertAdmin(actor: User) {
  if (actor.role !== 'ADMIN') throw new ForbiddenError('ADMIN_ONLY', 'Only Admins manage SOPs.');
}

export function validateTasks(tasks: SopTaskDefinition[]): void {
  if (tasks.length === 0) throw new ValidationError('NO_TASKS', 'Add at least one task before publishing.');
  for (const t of tasks) {
    if (!t.title.trim()) throw new ValidationError('TITLE_REQUIRED', 'Every task needs a title.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.deadline)) throw new ValidationError('BAD_DEADLINE', `“${t.title}” has an invalid deadline.`);
  }
}

/** Turn the SOP's draft into the next immutable version. */
export function publishSop(state: OrgState, args: { actor: User; sopId: string; at: string }): SopVersion {
  assertAdmin(args.actor);
  const sop = state.sops.get(args.sopId);
  if (!sop) throw new NotFoundError('SOP');
  if (sop.createdBy !== args.actor.id) throw new ForbiddenError('NOT_SOP_OWNER', 'Only the Admin who created this SOP can publish it.');
  if (sop.status === 'INACTIVE') throw new ConflictError('ARCHIVED', 'Restore this SOP before publishing it.');
  if (!sop.draftTasks) throw new ConflictError('NO_DRAFT', 'There are no unpublished changes.');
  validateTasks(sop.draftTasks);
  const version = (sop.currentVersion ?? 0) + 1;
  const v: SopVersion = {
    id: `${sop.id}-v${version}`,
    sopId: sop.id,
    version,
    publishedAt: args.at,
    publishedBy: args.actor.id,
    tasks: sop.draftTasks.map((t, i) => ({ ...t, order: i + 1 })),
  };
  state.sopVersions.push(v);
  sop.currentVersion = version;
  sop.draftTasks = null;
  sop.status = 'PUBLISHED';
  sop.updatedAt = args.at;
  logActivity(state, args.actor, { at: args.at, action: 'SOP_PUBLISHED', targetType: 'SOP', targetId: sop.id, summary: `Published ${sop.name} v${version}` });
  return v;
}

/** Assign a published SOP version to outlets the Admin currently owns. */
export function assignSop(
  state: OrgState,
  args: { actor: User; sopId: string; outletIds: string[]; effectiveFrom: string; applicableDays?: number[]; frequency?: 'DAILY' | 'WEEKLY'; at: string },
): SopAssignment {
  assertAdmin(args.actor);
  const sop = state.sops.get(args.sopId);
  if (!sop) throw new NotFoundError('SOP');
  if (sop.status !== 'PUBLISHED' || sop.currentVersion === null) throw new ValidationError('NOT_PUBLISHED', 'Publish the SOP before assigning it.');
  if (args.outletIds.length === 0) throw new ValidationError('NO_OUTLETS', 'Choose at least one outlet.');
  const owned = new Set(adminOutletIds(state, args.actor.id));
  if (args.outletIds.some((id) => !owned.has(id))) throw new NotFoundError('Outlet');
  // Past checklists are snapshots; an assignment can only start today or later.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.effectiveFrom) || args.effectiveFrom < dateKey(new Date(args.at))) {
    throw new ValidationError('BAD_START', 'The start date must be today or later.');
  }
  if (args.applicableDays && (args.applicableDays.length === 0 || args.applicableDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))) {
    throw new ValidationError('BAD_DAYS', 'Choose at least one day of the week.');
  }
  const clash = state.sopAssignments.find(
    (x) => x.sopId === sop.id && x.active && (x.effectiveTo === null || x.effectiveTo >= args.effectiveFrom) && x.outletIds.some((o) => args.outletIds.includes(o)),
  );
  if (clash) {
    const outlet = state.outlets.get(clash.outletIds.find((o) => args.outletIds.includes(o))!);
    throw new ConflictError('ALREADY_ASSIGNED', `${sop.name} is already assigned to ${outlet ? `${outlet.name} – ${outlet.area}` : 'that outlet'}. Upgrade or stop that assignment first.`);
  }
  const a: SopAssignment = {
    id: nextId(state, 'sa'),
    sopId: sop.id,
    sopVersion: sop.currentVersion,
    outletIds: [...new Set(args.outletIds)],
    effectiveFrom: args.effectiveFrom,
    effectiveTo: null,
    frequency: args.frequency ?? 'DAILY',
    applicableDays: args.applicableDays ?? [0, 1, 2, 3, 4, 5, 6],
    active: true,
    createdBy: args.actor.id,
    createdAt: args.at,
  };
  state.sopAssignments.push(a);
  logActivity(state, args.actor, {
    at: args.at,
    action: 'SOP_ASSIGNED',
    targetType: 'SOP',
    targetId: sop.id,
    summary: `Assigned ${sop.name} v${a.sopVersion} to ${a.outletIds.length} outlet${a.outletIds.length > 1 ? 's' : ''}`,
  });
  return a;
}

/** Does an assignment produce a checklist for this outlet on this date? */
export function assignmentAppliesOn(a: SopAssignment, outletId: string, date: string, weekday: number): boolean {
  return (
    a.active &&
    a.outletIds.includes(outletId) &&
    a.effectiveFrom <= date &&
    (a.effectiveTo === null || date <= a.effectiveTo) &&
    a.applicableDays.includes(weekday)
  );
}
