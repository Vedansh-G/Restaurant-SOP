import { ChevronDown, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type { DailyChecklist, Outlet } from '../../types/domain';
import { deriveTaskStatus, isSubmitted } from '../../utils/status';
import { TaskItem } from './TaskItem';

const META = {
  START_OF_DAY: { title: 'Start of Day', icon: Sun, tint: 'bg-amber-50 text-amber-600' },
  END_OF_DAY: { title: 'End of Day', icon: Moon, tint: 'bg-indigo-50 text-indigo-600' },
} as const;

interface Props {
  checklist: DailyChecklist;
  outlet: Outlet;
  defaultOpen?: boolean;
  defaultTasksOpen?: boolean;
  linkToTaskDetails?: boolean;
}

export function ChecklistSection({
  checklist,
  outlet,
  defaultOpen = false,
  defaultTasksOpen = false,
  linkToTaskDetails = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const meta = META[checklist.type];
  const Icon = meta.icon;

  const statuses = checklist.tasks.map(deriveTaskStatus);
  const done = statuses.filter(isSubmitted).length;
  const redo = statuses.filter((s) => s === 'REJECTED').length;
  const total = checklist.tasks.length;

  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-4 p-4 text-left" aria-expanded={open}>
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${meta.tint}`}>
          <Icon className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold">{meta.title}</span>
            <span className="text-base font-semibold text-ink-soft">
              {done}/{total}
            </span>
          </span>
          <span className="mt-2 block">
            <ProgressBar value={done} max={total} tone={done === total ? 'success' : 'primary'} label={`${meta.title} progress`} />
          </span>
          {redo > 0 && (
            <span className="mt-2 block text-sm font-semibold text-danger">
              {redo} task{redo > 1 ? 's' : ''} need{redo > 1 ? '' : 's'} redo
            </span>
          )}
        </span>
        <ChevronDown className={`h-6 w-6 shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul className="space-y-3 border-t border-line bg-canvas/60 p-3">
          {checklist.tasks.map((task, i) => (
            <TaskItem
              key={task.id}
              task={task}
              index={i}
              outlet={outlet}
              defaultOpen={defaultTasksOpen}
              linkToTaskDetails={linkToTaskDetails}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
