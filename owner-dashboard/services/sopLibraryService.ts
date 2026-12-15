import type { ChecklistType, SopAssignment, SopStatus, SopTaskDefinition } from '@/types/model';
import { dateKey } from '@/utils/date';
import { latency } from './api';
import { begin, type CallContext } from './internal/serviceContext';
import { outletRef, userName, type OutletRef, type Ref } from './internal/orgViews';
import { NotFoundError } from './rules/errors';
import { assignmentLiveOn, type SopDetailsInput } from './rules/sopLibrary';
import { versionsOf } from './rules/sopVersioning';
import { execute } from './server/orgStore';

/**
 * SOP library and assignments for Admins (ARCHITECTURE.md §2, §4).
 * The library is shared: every Admin can read every template and assign published ones to the
 * outlets they own. Only a template's creator can change it. Assignment details are shown only for
 * the caller's own outlets; other outlets appear as a count, never by name.
 *
 * Future endpoints: GET/POST /sops, PATCH /sops/:id, POST /sops/:id/publish, POST /sops/:id/archive,
 * DELETE /sops/:id, GET /sops/:id/versions, GET/POST /sop-assignments, POST /sop-assignments/:id/end,
 * POST /sop-assignments/:id/upgrade.
 * MOCK: all data lives in the browser's mock store.
 */

export type { SopDetailsInput } from './rules/sopLibrary';

export interface SopSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  checklistType: ChecklistType;
  status: SopStatus;
  currentVersion: number | null;
  taskCount: number;
  hasDraft: boolean;
  owner: Ref;
  /** The caller created it, so they may change it. */
  mine: boolean;
  updatedAt: string;
  /** Live assignments at the caller's outlets. */
  myOutlets: number;
  /** Live assignments elsewhere (count only). */
  otherOutlets: number;
}

function liveOutlets(ctx: CallContext, sopId: string) {
  const today = dateKey(new Date(ctx.now));
  const mine = new Set<string>();
  const other = new Set<string>();
  const scope = new Set(ctx.scope);
  for (const a of ctx.state.sopAssignments) {
    if (a.sopId !== sopId || !assignmentLiveOn(a, today)) continue;
    for (const o of a.outletIds) (scope.has(o) ? mine : other).add(o);
  }
  return { mine: mine.size, other: other.size };
}

function summary(ctx: CallContext, sopId: string): SopSummary {
  const sop = ctx.state.sops.get(sopId)!;
  const latest = sop.currentVersion ? versionsOf(ctx.state, sop.id).at(-1) : undefined;
  const live = liveOutlets(ctx, sop.id);
  return {
    id: sop.id,
    name: sop.name,
    description: sop.description,
    category: sop.category,
    checklistType: sop.checklistType,
    status: sop.status,
    currentVersion: sop.currentVersion,
    taskCount: latest?.tasks.length ?? sop.draftTasks?.length ?? 0,
    hasDraft: sop.draftTasks !== null,
    owner: { id: sop.createdBy, name: userName(ctx.state, sop.createdBy) },
    mine: sop.createdBy === ctx.actor.id,
    updatedAt: sop.updatedAt,
    myOutlets: live.mine,
    otherOutlets: live.other,
  };
}

/** A template nobody has published yet is private to its creator. */
function visibleTo(ctx: CallContext, sop: { createdBy: string; currentVersion: number | null }) {
  return sop.currentVersion !== null || sop.createdBy === ctx.actor.id;
}

export async function listSops(actorId: string): Promise<SopSummary[]> {
  await latency(80, 180);
  const ctx = begin(actorId, 'sops.view');
  return [...ctx.state.sops.values()]
    .filter((s) => visibleTo(ctx, s))
    .map((s) => summary(ctx, s.id))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name));
}

export interface SopVersionView {
  version: number;
  publishedAt: string;
  publishedBy: Ref;
  tasks: SopTaskDefinition[];
}

export interface AssignmentView {
  id: string;
  sopId: string;
  sopName: string;
  version: number;
  latestVersion: number | null;
  sopStatus: SopStatus;
  /** Only the caller's own outlets. */
  outlets: OutletRef[];
  /** Outlets of other Admins on the same record (count only). */
  otherOutlets: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  frequency: 'DAILY' | 'WEEKLY';
  applicableDays: number[];
  state: 'LIVE' | 'SCHEDULED' | 'ENDED';
  createdBy: Ref;
  createdAt: string;
}

function assignmentView(ctx: CallContext, a: SopAssignment): AssignmentView {
  const scope = new Set(ctx.scope);
  const today = dateKey(new Date(ctx.now));
  const sop = ctx.state.sops.get(a.sopId);
  const live = assignmentLiveOn(a, today);
  return {
    id: a.id,
    sopId: a.sopId,
    sopName: sop?.name ?? 'Deleted SOP',
    version: a.sopVersion,
    latestVersion: sop?.currentVersion ?? null,
    sopStatus: sop?.status ?? 'INACTIVE',
    outlets: a.outletIds.filter((o) => scope.has(o)).map((o) => outletRef(ctx.state, o)),
    otherOutlets: a.outletIds.filter((o) => !scope.has(o)).length,
    effectiveFrom: a.effectiveFrom,
    effectiveTo: a.active ? a.effectiveTo : a.effectiveTo ?? a.effectiveFrom,
    frequency: a.frequency,
    applicableDays: a.applicableDays,
    state: !live ? 'ENDED' : a.effectiveFrom > today ? 'SCHEDULED' : 'LIVE',
    createdBy: { id: a.createdBy, name: userName(ctx.state, a.createdBy) },
    createdAt: a.createdAt,
  };
}

/** Assignments that touch the caller's outlets (the Owner sees all). */
function visibleAssignments(ctx: CallContext, keep: (a: SopAssignment) => boolean = () => true): AssignmentView[] {
  const scope = new Set(ctx.scope);
  return ctx.state.sopAssignments
    .filter((a) => keep(a) && a.outletIds.some((o) => scope.has(o)))
    .map((a) => assignmentView(ctx, a))
    .sort((a, b) => (a.state === 'ENDED') === (b.state === 'ENDED') ? b.effectiveFrom.localeCompare(a.effectiveFrom) : a.state === 'ENDED' ? 1 : -1);
}

export interface SopDetail {
  sop: SopSummary;
  versions: SopVersionView[];
  /** Unpublished edits, or null. Only shown to the owner. */
  draft: SopTaskDefinition[] | null;
  assignments: AssignmentView[];
}

export async function getSopDetail(actorId: string, sopId: string): Promise<SopDetail> {
  await latency(80, 180);
  const ctx = begin(actorId, 'sops.view');
  const sop = ctx.state.sops.get(sopId);
  if (!sop || !visibleTo(ctx, sop)) throw new NotFoundError('SOP');
  const mine = sop.createdBy === ctx.actor.id;
  return {
    sop: summary(ctx, sop.id),
    versions: versionsOf(ctx.state, sop.id)
      .map((v) => ({ version: v.version, publishedAt: v.publishedAt, publishedBy: { id: v.publishedBy, name: userName(ctx.state, v.publishedBy) }, tasks: v.tasks }))
      .reverse(),
    draft: mine ? sop.draftTasks : null,
    assignments: visibleAssignments(ctx, (a) => a.sopId === sop.id),
  };
}

export async function listAssignments(actorId: string): Promise<{ assignments: AssignmentView[]; outlets: OutletRef[]; sops: SopSummary[] }> {
  await latency(80, 180);
  const ctx = begin(actorId, 'sops.assign');
  return {
    assignments: visibleAssignments(ctx),
    outlets: ctx.scope.map((o) => outletRef(ctx.state, o)),
    sops: [...ctx.state.sops.values()].filter((s) => s.status === 'PUBLISHED').map((s) => summary(ctx, s.id)).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ---------- commands (all re-authorised by the mock server) ----------

const write = async () => latency(150, 300);

/** Task ids are created here so a journalled command replays identically. */
export function newTaskId(): string {
  return `t-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export async function createSop(actorId: string, input: SopDetailsInput): Promise<string> {
  await write();
  const sopId = `sop-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  execute(actorId, { type: 'CREATE_SOP', sopId, input });
  return sopId;
}

export async function updateSop(actorId: string, sopId: string, input: SopDetailsInput): Promise<void> {
  await write();
  execute(actorId, { type: 'UPDATE_SOP', sopId, input });
}

export async function saveSopDraft(actorId: string, sopId: string, tasks: SopTaskDefinition[]): Promise<void> {
  await write();
  execute(actorId, { type: 'SAVE_SOP_DRAFT', sopId, tasks });
}

export async function discardSopDraft(actorId: string, sopId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'DISCARD_SOP_DRAFT', sopId });
}

export async function publishSop(actorId: string, sopId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'PUBLISH_SOP', sopId });
}

export async function deleteSop(actorId: string, sopId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'DELETE_SOP', sopId });
}

export async function setSopArchived(actorId: string, sopId: string, archived: boolean): Promise<void> {
  await write();
  execute(actorId, { type: archived ? 'ARCHIVE_SOP' : 'RESTORE_SOP', sopId });
}

export async function assignSop(
  actorId: string,
  input: { sopId: string; outletIds: string[]; effectiveFrom: string; applicableDays: number[]; frequency: 'DAILY' | 'WEEKLY' },
): Promise<void> {
  await write();
  execute(actorId, { type: 'ASSIGN_SOP', ...input });
}

export async function endAssignment(actorId: string, assignmentId: string, outletIds?: string[]): Promise<void> {
  await write();
  execute(actorId, { type: 'END_SOP_ASSIGNMENT', assignmentId, outletIds });
}

export async function upgradeAssignment(actorId: string, assignmentId: string): Promise<void> {
  await write();
  execute(actorId, { type: 'UPGRADE_SOP_ASSIGNMENT', assignmentId });
}
