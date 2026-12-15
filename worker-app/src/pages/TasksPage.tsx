import { AppHeader } from '../components/layout/AppHeader';
import { FullScreenLoader } from '../components/ui/FullScreenLoader';
import { EmptyState, ErrorState } from '../components/ui/StateMessage';
import { useSession } from '../features/auth/AuthContext';
import { ChecklistSection } from '../features/checklist/ChecklistSection';
import { useChecklists } from '../features/checklist/ChecklistContext';

export function TasksPage() {
  const { outlet } = useSession();
  const { today, ready, error, reload } = useChecklists();

  return (
    <div className="min-h-dvh">
      <AppHeader title="My Tasks" />
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4 pb-10">
        {error ? (
          <ErrorState title="Could not load your tasks" message={error} action={{ label: 'Try Again', onClick: reload }} />
        ) : !ready ? (
          <FullScreenLoader label="Loading your tasks…" />
        ) : today.length === 0 ? (
          <EmptyState title="No checklist today" message="You have no tasks assigned for today. Check with your manager." />
        ) : (
          <>
            <p className="px-1 text-sm text-ink-soft">
              Today’s checklists and progress. Open a task for its full instructions, evidence requirements, and completion options.
            </p>
            {today.map((checklist) => (
              <ChecklistSection
                key={checklist.id}
                checklist={checklist}
                outlet={outlet}
                defaultOpen
                defaultTasksOpen
                linkToTaskDetails
              />
            ))}
          </>
        )}
      </main>
    </div>
  );
}
