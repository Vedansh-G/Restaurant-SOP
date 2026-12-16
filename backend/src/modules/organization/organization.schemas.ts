import { z } from 'zod';

const timezoneSchema = z.string().trim().min(1).refine((timezone) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}, 'Must be a valid IANA timezone.');

const OutletFieldsSchema = z.object({
  name: z.string().trim().min(1).max(160),
  area: z.string().trim().min(1).max(160),
  city: z.string().trim().min(1).max(160),
  address: z.string().trim().min(1).max(500),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  timezone: timezoneSchema,
  geofenceRadiusM: z.number().int().min(1).max(10_000),
});

export const CreateOutletRequestSchema = OutletFieldsSchema.strict();

export const UpdateOutletRequestSchema = OutletFieldsSchema.partial()
  .extend({ status: z.enum(['ACTIVE', 'INACTIVE']).optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one outlet field must be provided.');

export const AssignOutletAdminRequestSchema = z.object({
  adminUserId: z.uuid().nullable(),
  expectedAdminUserId: z.uuid().nullable().optional(),
}).strict();

export const OutletIdParamsSchema = z.object({
  outletId: z.uuid(),
}).strict();

export const OutletResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  area: z.string(),
  city: z.string(),
  address: z.string(),
  location: z.object({
    lat: z.number(),
    lng: z.number(),
  }).strict(),
  timezone: z.string(),
  geofenceRadiusM: z.number().int(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  admin: z.object({
    id: z.uuid(),
    name: z.string(),
  }).strict().nullable(),
}).strict();

export const OutletListResponseSchema = z.object({
  outlets: z.array(OutletResponseSchema),
}).strict();

export const OutletAdminAssignmentResponseSchema = z.object({
  outletId: z.uuid(),
  adminUserId: z.uuid().nullable(),
}).strict();

export type CreateOutletRequest = z.infer<typeof CreateOutletRequestSchema>;
export type UpdateOutletRequest = z.infer<typeof UpdateOutletRequestSchema>;
export type AssignOutletAdminRequest = z.infer<typeof AssignOutletAdminRequestSchema>;
