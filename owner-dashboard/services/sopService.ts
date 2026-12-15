import type { ChecklistType, SopTemplate, SopTemplateTask } from '@/types/domain';
import { CURRENT_USER, latency, NotFoundError } from './api';
import { mockDb } from './mockDb';

export type SopTaskInput = Omit<SopTemplateTask, 'id'>;

function sortByDeadline(tasks: SopTemplateTask[]) {
  return [...tasks].sort((a, b) => a.deadline.localeCompare(b.deadline));
}

function update(outletId: string, type: ChecklistType, fn: (tasks: SopTemplateTask[]) => SopTemplateTask[]): SopTemplate {
  const current = mockDb.templates(outletId)?.[type];
  if (!current) throw new NotFoundError('SOP template');
  const next: SopTemplate = {
    ...current,
    tasks: sortByDeadline(fn(current.tasks)),
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: CURRENT_USER.name,
  };
  mockDb.saveTemplate(next);
  return next;
}

/**
 * SOP template management. Each change creates a new template version; checklists that were
 * already generated keep the version they were created from.
 */
export const sopService = {
  /** GET /outlets/:id/sop-templates */
  async getTemplates(outletId: string): Promise<Record<ChecklistType, SopTemplate>> {
    await latency();
    const t = mockDb.templates(outletId);
    if (!t) throw new NotFoundError('Outlet');
    return t;
  },

  /** POST /outlets/:id/sop-templates/:type/tasks */
  async addTask(outletId: string, type: ChecklistType, input: SopTaskInput): Promise<SopTemplate> {
    await latency(250, 500);
    const id = `${outletId}-custom-${Date.now().toString(36)}`;
    return update(outletId, type, (tasks) => [...tasks, { ...input, id }]);
  },

  /** PUT /outlets/:id/sop-templates/:type/tasks/:taskId */
  async updateTask(outletId: string, type: ChecklistType, taskId: string, input: SopTaskInput): Promise<SopTemplate> {
    await latency(250, 500);
    return update(outletId, type, (tasks) => {
      if (!tasks.some((t) => t.id === taskId)) throw new NotFoundError('Task');
      return tasks.map((t) => (t.id === taskId ? { ...input, id: taskId } : t));
    });
  },

  /** DELETE /outlets/:id/sop-templates/:type/tasks/:taskId */
  async deleteTask(outletId: string, type: ChecklistType, taskId: string): Promise<SopTemplate> {
    await latency(250, 500);
    return update(outletId, type, (tasks) => tasks.filter((t) => t.id !== taskId));
  },
};
