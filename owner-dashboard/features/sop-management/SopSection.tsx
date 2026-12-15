'use client';

import { Camera, Clock, Moon, Pencil, Plus, Sun, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/States';
import { sopService } from '@/services/sopService';
import type { SopTemplate, SopTemplateTask } from '@/types/domain';
import { formatDeadline, relativeTime } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';
import { SopTaskForm } from './SopTaskForm';

type Dialog = { kind: 'add' } | { kind: 'edit'; task: SopTemplateTask } | { kind: 'delete'; task: SopTemplateTask } | null;

export function SopSection({ template, onChanged }: { template: SopTemplate; onChanged(t: SopTemplate): void }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const label = CHECKLIST_LABEL[template.type];
  const Icon = template.type === 'START_OF_DAY' ? Sun : Moon;
  const close = () => setDialog(null);

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Icon className={`h-4 w-4 ${template.type === 'START_OF_DAY' ? 'text-amber-500' : 'text-indigo-500'}`} />
          {label} SOP
        </span>
      }
      description={
        <>
          {template.tasks.length} tasks · Template v{template.version} · edited {relativeTime(template.updatedAt)} by {template.updatedBy}
        </>
      }
      actions={
        <Button size="sm" icon={<Plus />} onClick={() => setDialog({ kind: 'add' })}>
          Add task
        </Button>
      }
    >
      {template.tasks.length === 0 ? (
        <EmptyState title="No tasks in this checklist" message="Add the first task workers should complete." />
      ) : (
        <ol className="divide-y divide-line-soft">
          {template.tasks.map((task, i) => (
            <li key={task.id} className="flex items-start gap-3 px-4 py-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-line-soft text-xs font-medium text-ink-soft">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{task.title}</p>
                <p className="mt-0.5 text-sm text-ink-soft">{task.description}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                    <Clock className="h-3.5 w-3.5" /> Due {formatDeadline(task.deadline)}
                  </span>
                  {task.photoRequired ? (
                    <Badge tone="primary" dot={false}>
                      <Camera className="h-3 w-3" /> Photo required
                    </Badge>
                  ) : (
                    <Badge tone="neutral" dot={false}>
                      Photo optional
                    </Badge>
                  )}
                  {task.instructions.length > 0 && <span className="text-xs text-ink-muted">{task.instructions.length} steps</span>}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="sm" icon={<Pencil />} onClick={() => setDialog({ kind: 'edit', task })} aria-label={`Edit ${task.title}`}>
                  <span className="hidden sm:inline">Edit</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 />}
                  onClick={() => setDialog({ kind: 'delete', task })}
                  aria-label={`Delete ${task.title}`}
                  className="hover:!text-danger"
                >
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}

      {dialog?.kind === 'add' && (
        <SopTaskForm
          checklistLabel={label}
          onClose={close}
          onSave={async (input) => onChanged(await sopService.addTask(template.outletId, template.type, input))}
        />
      )}
      {dialog?.kind === 'edit' && (
        <SopTaskForm
          checklistLabel={label}
          initial={dialog.task}
          onClose={close}
          onSave={async (input) => onChanged(await sopService.updateTask(template.outletId, template.type, dialog.task.id, input))}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete this task?"
          confirmLabel="Delete task"
          message={
            <>
              <p>
                <span className="font-medium text-ink">“{dialog.task.title}”</span> will be removed from the {label} template.
              </p>
              <p className="mt-2">
                Workers won’t see it from tomorrow’s checklist. Today’s checklist and past records keep it, along with any photos already
                submitted.
              </p>
            </>
          }
          onClose={close}
          onConfirm={async () => onChanged(await sopService.deleteTask(template.outletId, template.type, dialog.task.id))}
        />
      )}
    </Panel>
  );
}
