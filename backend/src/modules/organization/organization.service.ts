import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { AuthContext, UserRole } from '../auth/auth.store.ts';
import { AppError } from '../../shared/errors/app-error.ts';
import {
  adminProfiles,
  outletAdminAssignments,
  outlets,
  schema,
  supervisorOutletAssignments,
  workerOutletAssignments,
  users,
} from '../../database/schema.ts';
import type {
  AssignOutletAdminRequest,
  CreateOutletRequest,
  UpdateOutletRequest,
} from './organization.schemas.ts';

type Database = NodePgDatabase<typeof schema>;

type OutletRow = typeof outlets.$inferSelect;

function forbidden(): AppError {
  return new AppError(403, 'FORBIDDEN', 'You do not have access to this action.');
}

function notFound(): AppError {
  return new AppError(404, 'NOT_FOUND', 'The requested outlet was not found.');
}

function conflict(): AppError {
  return new AppError(409, 'STALE_OWNERSHIP', 'Outlet ownership changed. Refresh and try again.');
}

async function accessibleOutletIds(db: Database, context: AuthContext): Promise<string[] | null> {
  if (context.role === 'OWNER') return null;

  if (context.role === 'ADMIN') {
    const rows = await db
      .select({ outletId: outletAdminAssignments.outletId })
      .from(outletAdminAssignments)
      .where(and(
        eq(outletAdminAssignments.organizationId, context.organizationId),
        eq(outletAdminAssignments.adminUserId, context.userId),
        isNull(outletAdminAssignments.endedAt),
      ));
    return rows.map((row) => row.outletId);
  }

  if (context.role === 'SUPERVISOR') {
    const rows = await db
      .select({ outletId: supervisorOutletAssignments.outletId })
      .from(supervisorOutletAssignments)
      .where(and(
        eq(supervisorOutletAssignments.organizationId, context.organizationId),
        eq(supervisorOutletAssignments.supervisorUserId, context.userId),
        isNull(supervisorOutletAssignments.endedAt),
      ));
    return rows.map((row) => row.outletId);
  }

  const rows = await db
    .select({ outletId: workerOutletAssignments.outletId })
    .from(workerOutletAssignments)
    .where(and(
      eq(workerOutletAssignments.organizationId, context.organizationId),
      eq(workerOutletAssignments.workerUserId, context.userId),
      isNull(workerOutletAssignments.endedAt),
    ));
  return rows.map((row) => row.outletId);
}

async function currentAdminNames(db: Database, context: AuthContext, outletIds: string[]) {
  if (outletIds.length === 0) return new Map<string, { id: string; name: string }>();
  const rows = await db
    .select({
      outletId: outletAdminAssignments.outletId,
      id: users.id,
      name: users.displayName,
    })
    .from(outletAdminAssignments)
    .innerJoin(users, and(
      eq(users.organizationId, outletAdminAssignments.organizationId),
      eq(users.id, outletAdminAssignments.adminUserId),
    ))
    .where(and(
      eq(outletAdminAssignments.organizationId, context.organizationId),
      inArray(outletAdminAssignments.outletId, outletIds),
      isNull(outletAdminAssignments.endedAt),
    ));
  return new Map(rows.map((row) => [row.outletId, { id: row.id, name: row.name }]));
}

function toResponse(row: OutletRow, admin: { id: string; name: string } | null) {
  return {
    id: row.id,
    name: row.name,
    area: row.area,
    city: row.city,
    address: row.address,
    location: { lat: row.latitude, lng: row.longitude },
    timezone: row.timezone,
    geofenceRadiusM: row.geofenceRadiusM,
    status: row.status,
    admin,
  };
}

async function findAccessibleOutlet(db: Database, context: AuthContext, outletId: string): Promise<OutletRow> {
  const allowed = await accessibleOutletIds(db, context);
  if (allowed && !allowed.includes(outletId)) throw notFound();

  const row = (await db
    .select()
    .from(outlets)
    .where(and(
      eq(outlets.organizationId, context.organizationId),
      eq(outlets.id, outletId),
    ))
    .limit(1))[0];
  if (!row) throw notFound();
  return row;
}

export async function listOutlets(db: Database, context: AuthContext) {
  const allowed = await accessibleOutletIds(db, context);
  if (allowed && allowed.length === 0) return { outlets: [] };
  const rows = await db
    .select()
    .from(outlets)
    .where(and(
      eq(outlets.organizationId, context.organizationId),
      allowed ? inArray(outlets.id, allowed) : undefined,
    ))
    .orderBy(asc(outlets.name), asc(outlets.area), asc(outlets.id));
  const admins = await currentAdminNames(db, context, rows.map((row) => row.id));
  return { outlets: rows.map((row) => toResponse(row, admins.get(row.id) ?? null)) };
}

export async function getOutlet(db: Database, context: AuthContext, outletId: string) {
  const row = await findAccessibleOutlet(db, context, outletId);
  const admins = await currentAdminNames(db, context, [outletId]);
  return toResponse(row, admins.get(outletId) ?? null);
}

export async function createOutlet(db: Database, context: AuthContext, input: CreateOutletRequest) {
  if (context.role !== 'OWNER') throw forbidden();
  const [row] = await db
    .insert(outlets)
    .values({
      organizationId: context.organizationId,
      ...input,
    })
    .returning();
  return toResponse(row, null);
}

export async function updateOutlet(
  db: Database,
  context: AuthContext,
  outletId: string,
  input: UpdateOutletRequest,
) {
  if (context.role !== 'OWNER' && context.role !== 'ADMIN') throw forbidden();
  await findAccessibleOutlet(db, context, outletId);
  const [row] = await db
    .update(outlets)
    .set({ ...input, updatedAt: sql`now()` })
    .where(and(
      eq(outlets.organizationId, context.organizationId),
      eq(outlets.id, outletId),
    ))
    .returning();
  const admins = await currentAdminNames(db, context, [outletId]);
  return toResponse(row, admins.get(outletId) ?? null);
}

function canAssignOutlets(role: UserRole): boolean {
  return role === 'OWNER';
}

export async function assignOutletAdmin(
  db: Database,
  context: AuthContext,
  outletId: string,
  input: AssignOutletAdminRequest,
) {
  if (!canAssignOutlets(context.role)) throw forbidden();
  return db.transaction(async (tx) => {
    const outlet = (await tx
      .select({ id: outlets.id })
      .from(outlets)
      .where(and(
        eq(outlets.organizationId, context.organizationId),
        eq(outlets.id, outletId),
      ))
      .for('update')
      .limit(1))[0];
    if (!outlet) throw notFound();

    const current = (await tx
      .select({
        id: outletAdminAssignments.id,
        adminUserId: outletAdminAssignments.adminUserId,
        startedAt: outletAdminAssignments.startedAt,
      })
      .from(outletAdminAssignments)
      .where(and(
        eq(outletAdminAssignments.organizationId, context.organizationId),
        eq(outletAdminAssignments.outletId, outletId),
        isNull(outletAdminAssignments.endedAt),
      ))
      .for('update')
      .limit(1))[0] ?? null;

    if (input.expectedAdminUserId !== undefined && input.expectedAdminUserId !== (current?.adminUserId ?? null)) {
      throw conflict();
    }
    if (input.adminUserId === (current?.adminUserId ?? null)) {
      return { outletId, adminUserId: current?.adminUserId ?? null };
    }

    if (input.adminUserId !== null) {
      const activeAdmin = (await tx
        .select({ id: adminProfiles.userId })
        .from(adminProfiles)
        .innerJoin(users, and(
          eq(users.organizationId, adminProfiles.organizationId),
          eq(users.id, adminProfiles.userId),
        ))
        .where(and(
          eq(adminProfiles.organizationId, context.organizationId),
          eq(adminProfiles.userId, input.adminUserId),
          eq(users.status, 'ACTIVE'),
        ))
        .limit(1))[0];
      if (!activeAdmin) throw new AppError(404, 'ADMIN_NOT_FOUND', 'The requested Admin was not found.');
    }

    if (current) {
      await tx
        .update(outletAdminAssignments)
        .set({
          endedAt: sql`greatest(clock_timestamp(), ${current.startedAt} + interval '1 microsecond')`,
          endReason: input.adminUserId === null ? 'RELEASED' : 'REASSIGNED',
        })
        .where(eq(outletAdminAssignments.id, current.id));
    }

    if (input.adminUserId !== null) {
      await tx.insert(outletAdminAssignments).values({
        organizationId: context.organizationId,
        outletId,
        adminUserId: input.adminUserId,
        assignedByUserId: context.userId,
      });
    }

    return { outletId, adminUserId: input.adminUserId };
  });
}
