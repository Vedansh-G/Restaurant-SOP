import { useNavigate, useParams } from 'react-router';
import { AppHeader } from '../components/layout/AppHeader';
import { FullScreenLoader } from '../components/ui/FullScreenLoader';
import { ErrorState } from '../components/ui/StateMessage';
import { useSession } from '../features/auth/AuthContext';
import { TaskItem } from '../features/checklist/TaskItem';
import { useChecklists } from '../features/checklist/ChecklistContext';

export function TaskDetailsPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { outlet } = useSession();
  const { today, ready, error, reload } = useChecklists();
  const entry = today
    .flatMap((checklist) => checklist.tasks.map((task, index) => ({ checklist, task, index })))
    .find(({ task }) => task.id === taskId);

  return (
    <div className="min-h-dvh">
      <AppHeader title="Task details" backTo="/tasks" />
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4 pb-10">
        {error ? (
          <ErrorState title="Could not load this task" message={error} action={{ label: 'Try Again', onClick: reload }} />
        ) : !ready ? (
          <FullScreenLoader label="Loading task…" />
        ) : !entry ? (
          <ErrorState
            title="Task not found"
            message="This task is not available in your locally saved checklists. It may have expired or belong to another account."
            action={{ label: 'Back to My Tasks', onClick: () => navigate('/tasks', { replace: true }) }}
          />
        ) : (
          <>
            <p className="px-1 text-sm text-ink-soft">
              {entry.checklist.type === 'START_OF_DAY' ? 'Start of Day' : 'End of Day'} checklist · {entry.checklist.date}
            </p>
            <ul>
              <TaskItem task={entry.task} index={entry.index} outlet={outlet} defaultOpen />
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
