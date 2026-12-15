import type { DailyChecklist, TaskInstance } from '@/types/model';
import type { ComplianceStats, TaskEvaluation, TaskOutcome } from '@/utils/compliance';
import { latency } from './api';
import { begin } from './internal/serviceContext';
import { outletRef, submissionView, type OutletRef, type SubmissionView } from './internal/orgViews';
import { complianceOf, evaluateTasks, submissionsOf, tasksFor, type DateRange, type TaskRow } from './rules/metrics';
import { NotFoundError } from './rules/errors';

export interface ChecklistTaskInspection {
  task: TaskInstance;
  worker: { id: string; name: string };
  evaluation: TaskEvaluation;
  submissions: SubmissionView[];
}

export interface ChecklistInspectionView {
  checklist: DailyChecklist;
  outlet: OutletRef;
  stats: ComplianceStats;
  tasks: ChecklistTaskInspection[];
}

export interface SupervisorChecklistInspection {
  range: DateRange;
  outlets: OutletRef[];
  checklists: ChecklistInspectionView[];
}

export interface ChecklistPendingCounts {
  awaitingReview: number;
  awaitingSync: number;
}

export function countPendingTaskOutcomes(outcomes: Iterable<TaskOutcome>): ChecklistPendingCounts {
  const counts: ChecklistPendingCounts = { awaitingReview: 0, awaitingSync: 0 };
  for (const outcome of outcomes) {
    if (outcome === 'AWAITING_REVIEW') counts.awaitingReview++;
    else if (outcome === 'AWAITING_SYNC') counts.awaitingSync++;
  }
  return counts;
}

/** Generated checklists and their task attempts, limited to the Supervisor's current outlet scope. */
export async function getSupervisorChecklists(actorId: string, range: DateRange): Promise<SupervisorChecklistInspection> {
  await latency(100, 220);
  const { state, now, scope } = begin(actorId, 'checklists.view');
  const rows = evaluateTasks(state, tasksFor(state, scope, range), now);
  const grouped = new Map<string, { checklist: DailyChecklist; rows: TaskRow[] }>();

  for (const row of rows) {
    const checklist = state.checklists.get(row.task.checklistId);
    if (!checklist) throw new NotFoundError('Checklist');
    let group = grouped.get(checklist.id);
    if (!group) {
      group = { checklist, rows: [] };
      grouped.set(checklist.id, group);
    }
    group.rows.push(row);
  }

  const checklists = [...grouped.values()]
    .map(({ checklist, rows: checklistRows }): ChecklistInspectionView => {
      const taskOrder = new Map(checklist.taskIds.map((id, index) => [id, index]));
      const tasks = [...checklistRows]
        .sort((a, b) => (taskOrder.get(a.task.id) ?? 0) - (taskOrder.get(b.task.id) ?? 0))
        .map(({ task, ev }): ChecklistTaskInspection => {
          const worker = state.users.get(task.assignedWorkerId);
          if (!worker || worker.role !== 'WORKER') throw new NotFoundError('Worker');
          return {
            task,
            worker: { id: worker.id, name: worker.name },
            evaluation: ev,
            submissions: submissionsOf(state, task.id).map((submission) => submissionView(state, submission)),
          };
        });

      return {
        checklist,
        outlet: outletRef(state, checklist.outletId),
        stats: complianceOf(checklistRows),
        tasks,
      };
    })
    .sort(
      (a, b) =>
        b.checklist.date.localeCompare(a.checklist.date) ||
        a.outlet.name.localeCompare(b.outlet.name) ||
        a.checklist.checklistType.localeCompare(b.checklist.checklistType) ||
        a.checklist.sopName.localeCompare(b.checklist.sopName),
    );

  return {
    range,
    outlets: scope.map((outletId) => outletRef(state, outletId)),
    checklists,
  };
}
