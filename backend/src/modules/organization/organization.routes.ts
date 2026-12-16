import type { FastifyPluginAsync } from 'fastify';
import { authenticateRequest } from '../auth/auth.guard.ts';
import type { AuthService } from '../auth/auth.service.ts';
import {
  AssignOutletAdminRequestSchema,
  CreateOutletRequestSchema,
  OutletAdminAssignmentResponseSchema,
  OutletIdParamsSchema,
  OutletListResponseSchema,
  OutletResponseSchema,
  UpdateOutletRequestSchema,
} from './organization.schemas.ts';
import { assignOutletAdmin, createOutlet, getOutlet, listOutlets, updateOutlet } from './organization.service.ts';

export interface OrganizationRouteOptions {
  authService: AuthService;
}

export const organizationRoutes: FastifyPluginAsync<OrganizationRouteOptions> = async (app, options) => {
  app.get('/outlets', async (request) => {
    const context = await authenticateRequest(options.authService, request);
    return OutletListResponseSchema.parse(await listOutlets(app.db, context));
  });

  app.post('/outlets', async (request, reply) => {
    const context = await authenticateRequest(options.authService, request);
    const body = CreateOutletRequestSchema.parse(request.body);
    const outlet = OutletResponseSchema.parse(await createOutlet(app.db, context, body));
    reply.code(201);
    return outlet;
  });

  app.get('/outlets/:outletId', async (request) => {
    const context = await authenticateRequest(options.authService, request);
    const { outletId } = OutletIdParamsSchema.parse(request.params);
    return OutletResponseSchema.parse(await getOutlet(app.db, context, outletId));
  });

  app.patch('/outlets/:outletId', async (request) => {
    const context = await authenticateRequest(options.authService, request);
    const { outletId } = OutletIdParamsSchema.parse(request.params);
    const body = UpdateOutletRequestSchema.parse(request.body);
    return OutletResponseSchema.parse(await updateOutlet(app.db, context, outletId, body));
  });

  app.put('/outlets/:outletId/admin', async (request) => {
    const context = await authenticateRequest(options.authService, request);
    const { outletId } = OutletIdParamsSchema.parse(request.params);
    const body = AssignOutletAdminRequestSchema.parse(request.body);
    return OutletAdminAssignmentResponseSchema.parse(
      await assignOutletAdmin(app.db, context, outletId, body),
    );
  });
};
