'use client';

import { Archive, ArchiveRestore, ArrowDown, ArrowUp, CalendarPlus, Camera, FilePlus2, Pencil, Plus, Rocket, Trash2, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent } from 'react';
import { PageHeader, Panel } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { SearchInput, Select } from '@/components/ui/FilterControls';
import { Modal } from '@/components/ui/Overlay';
import { EmptyState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { MockDataNote, QueryView } from '@/features/org/OrgBits';
import { messageOf } from '@/features/reviews/SubmissionReview';
import { SopTaskForm } from '@/features/sop-management/SopTaskForm';
import { useActorId, useOrgQuery } from '@/hooks/useOrgQuery';
import {
  createSop,
  deleteSop,
  discardSopDraft,
  getSopDetail,
  listSops,
  newTaskId,
  publishSop,
  saveSopDraft,
  setSopArchived,
  updateSop,
  type SopDetail,
  type SopDetailsInput,
  type SopSummary,
} from '@/services/sopLibraryService';
import type { ChecklistType, SopStatus, SopTaskDefinition } from '@/types/model';
import { formatDateTime } from '@/utils/date';
import { CHECKLIST_LABEL } from '@/utils/labels';
import { AssignmentTable, AssignSopModal } from './AdminAssignmentsScreen';
import { FormError, MockNote, SelectField, TextAreaField, TextField } from './FormFields';

/**
 * SOP library (ARCHITECTURE.md §4). Shared across Admins: anyone can read and assign a published
 * template, only its creator can change it. Published versions are never edited: changes go to a
 * draft, and publishing makes the next version. The services enforce all of this.
 */

export const SOP_STATUS: Record<SopStatus, { label: string; tone: 'neutral' | 'success' | 'warning' }> = {
  DRAFT: { label: 'Draft', tone: 'warning' },
  PUBLISHED: { label: 'Published', tone: 'success' },
  INACTIVE: { label: 'Archived', tone: 'neutral' },
};

export function SopStatusBadge({ status }: { status: SopStatus }) {
  const s = SOP_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

// ---------- library ----------

export function AdminSopLibraryScreen() {
  const q = useOrgQuery((actor) => listSops(actor), []);
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState<'ALL' | 'MINE'>('ALL');
  const [status, setStatus] = useState<'ALL' | SopStatus>('ALL');
  const [creating, setCreating] = useState(false);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (q.data ?? []).filter(
      (s) => (owner === 'ALL' || s.mine) && (status === 'ALL' || s.status === status) && (!needle || `${s.name} ${s.category} ${s.description}`.toLowerCase().includes(needle)),
    );
  }, [q.data, search, owner, status]);

  const columns: Column<SopSummary>[] = [
    {
      key: 'name',
      header: 'SOP',
      cell: (s) => (
        <span>
          <span className="font-medium">{s.name}</span>
          <span className="block text-xs text-ink-muted">{s.category}</span>
        </span>
      ),
    },
    { key: 'type', header: 'Checklist', cell: (s) => CHECKLIST_LABEL[s.checklistType] },
    {
      key: 'version',
      header: 'Version',
      cell: (s) => (
        <span className="whitespace-nowrap">
          {s.currentVersion ? `v${s.currentVersion}` : '—'}
          {s.hasDraft && s.mine && s.currentVersion !== null && <span className="ml-1.5 text-xs text-warning">draft changes</span>}
        </span>
      ),
    },
    { key: 'tasks', header: 'Tasks', align: 'right', cell: (s) => <span className="tabular-nums">{s.taskCount}</span> },
    {
      key: 'outlets',
      header: 'Live at',
      cell: (s) => (
        <span className="whitespace-nowrap text-sm">
          {s.myOutlets} of your outlets
          {s.otherOutlets > 0 && <span className="block text-xs text-ink-muted">+{s.otherOutlets} elsewhere</span>}
        </span>
      ),
    },
    { key: 'owner', header: 'Created by', className: 'hidden xl:table-cell', cell: (s) => (s.mine ? 'You' : s.owner.name) },
    { key: 'status', header: 'Status', cell: (s) => <SopStatusBadge status={s.status} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="SOP Management"
        subtitle="The SOP library is shared by all Admins. Assign any published SOP to your outlets; only the creator can change an SOP."
        actions={
          <Button icon={<FilePlus2 className="h-4 w-4" />} onClick={() => setCreating(true)}>
            New SOP
          </Button>
        }
      />
      <QueryView state={q}>
        {() => (
          <Panel title={`SOPs (${rows.length})`}>
            <div className="flex flex-col gap-2 border-b border-line px-5 py-3 lg:flex-row">
              <SearchInput value={search} onChange={setSearch} label="Search SOPs" placeholder="Search name or category…" />
              <Select<'ALL' | 'MINE'> value={owner} onChange={setOwner} label="Filter by creator" className="lg:w-44" options={[{ value: 'ALL', label: 'Whole library' }, { value: 'MINE', label: 'Created by me' }]} />
              <Select<'ALL' | SopStatus>
                value={status}
                onChange={setStatus}
                label="Filter by status"
                className="lg:w-40"
                options={[{ value: 'ALL', label: 'Any status' }, ...(Object.keys(SOP_STATUS) as SopStatus[]).map((k) => ({ value: k, label: SOP_STATUS[k].label }))]}
              />
            </div>
            <DataTable
              rows={rows}
              columns={columns}
              rowKey={(s) => s.id}
              onRowClick={(s) => router.push(`/admin/sops/${s.id}`)}
              caption="SOP library"
              empty={<EmptyState title="No SOPs match" />}
              mobileCard={(s) => (
                <div className="flex items-center justify-between gap-3">
                  <span>
                    <span className="font-medium">{s.name}</span>
                    <span className="block text-xs text-ink-muted">{s.currentVersion ? `v${s.currentVersion}` : 'Never published'} · {s.taskCount} tasks</span>
                  </span>
                  <SopStatusBadge status={s.status} />
                </div>
              )}
            />
          </Panel>
        )}
      </QueryView>
      <MockDataNote />
      {creating && <SopDetailsModal onClose={() => setCreating(false)} onCreated={(id) => router.push(`/admin/sops/${id}`)} />}
    </div>
  );
}

function SopDetailsModal({ sop, onClose, onCreated }: { sop?: SopSummary; onClose(): void; onCreated?(id: string): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const [form, setForm] = useState<SopDetailsInput>(
    sop ? { name: sop.name, description: sop.description, category: sop.category, checklistType: sop.checklistType } : { name: '', description: '', category: '', checklistType: 'START_OF_DAY' },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = sop?.currentVersion != null;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (sop) {
        await updateSop(actorId, sop.id, form);
        toast.show('success', 'SOP details saved');
        onClose();
      } else {
        const id = await createSop(actorId, form);
        toast.show('success', 'Draft SOP created', 'Add its tasks, then publish version 1.');
        onCreated?.(id);
      }
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={sop ? 'Edit SOP details' : 'New SOP'}
      description={sop ? 'Name and description changes show everywhere at once. Tasks are changed through a draft and a new version.' : 'It starts as a draft only you can see the tasks of.'}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="sop-details" loading={busy}>
            {sop ? 'Save' : 'Create draft'}
          </Button>
        </>
      }
    >
      <form id="sop-details" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Name" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} placeholder="e.g. Cold Room Check" />
        <TextField label="Category" value={form.category} onChange={(v) => setForm((f) => ({ ...f, category: v }))} placeholder="e.g. Food Safety" />
        <TextAreaField label="Description" value={form.description} onChange={(v) => setForm((f) => ({ ...f, description: v }))} rows={2} />
        {locked ? (
          <p className="text-sm">
            <span className="font-medium">Checklist:</span> {CHECKLIST_LABEL[form.checklistType]} <span className="text-xs text-ink-muted">(fixed once published)</span>
          </p>
        ) : (
          <SelectField<ChecklistType>
            label="Checklist"
            value={form.checklistType}
            onChange={(v) => setForm((f) => ({ ...f, checklistType: v }))}
            options={[
              { value: 'START_OF_DAY', label: CHECKLIST_LABEL.START_OF_DAY },
              { value: 'END_OF_DAY', label: CHECKLIST_LABEL.END_OF_DAY },
            ]}
          />
        )}
        <FormError error={error} />
      </form>
    </Modal>
  );
}

// ---------- detail ----------

export function AdminSopDetailScreen({ sopId }: { sopId: string }) {
  const q = useOrgQuery((actor) => getSopDetail(actor, sopId), [sopId]);
  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {q.data?.sop.name ?? 'SOP'}
            {q.data && <SopStatusBadge status={q.data.sop.status} />}
          </span>
        }
        subtitle={q.data ? `${q.data.sop.category} · ${CHECKLIST_LABEL[q.data.sop.checklistType]} · created by ${q.data.sop.mine ? 'you' : q.data.sop.owner.name}` : undefined}
        crumbs={[{ label: 'SOP Management', href: '/admin/sops' }, { label: q.data?.sop.name ?? 'SOP' }]}
      />
      <QueryView state={q}>{(d) => <SopBody d={d} />}</QueryView>
    </div>
  );
}

type Confirm = 'publish' | 'discard' | 'delete' | 'archive' | 'restore' | null;

function SopBody({ d }: { d: SopDetail }) {
  const actorId = useActorId();
  const toast = useToast();
  const router = useRouter();
  const s = d.sop;
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [assigning, setAssigning] = useState(false);
  const [openVersion, setOpenVersion] = useState<number | null>(d.versions[0]?.version ?? null);
  const latest = d.versions[0];
  const archived = s.status === 'INACTIVE';

  const actions: Record<Exclude<Confirm, null>, { title: string; message: string; label: string; tone: 'danger' | 'primary'; run(): Promise<void>; done: string }> = {
    publish: {
      title: `Publish version ${(s.currentVersion ?? 0) + 1}?`,
      message: s.currentVersion
        ? `Version ${s.currentVersion} stays unchanged, and so do outlets assigned to it. Use “Move to latest version” on an assignment to switch an outlet to v${s.currentVersion + 1}.`
        : 'After publishing, Admins can assign it to their outlets. Published versions can never be edited, only replaced by a newer version.',
      label: 'Publish',
      tone: 'primary',
      run: () => publishSop(actorId, s.id),
      done: 'Version published',
    },
    discard: { title: 'Discard draft changes?', message: `The draft goes back to version ${s.currentVersion}.`, label: 'Discard', tone: 'danger', run: () => discardSopDraft(actorId, s.id), done: 'Draft discarded' },
    delete: { title: `Delete “${s.name}”?`, message: 'It was never published, so nothing depends on it. This can’t be undone.', label: 'Delete', tone: 'danger', run: () => deleteSop(actorId, s.id), done: 'SOP deleted' },
    archive: {
      title: `Archive “${s.name}”?`,
      message: 'No Admin can assign it to more outlets. Outlets already using it keep their checklists until their Admin ends the assignment. History is kept.',
      label: 'Archive',
      tone: 'danger',
      run: () => setSopArchived(actorId, s.id, true),
      done: 'SOP archived',
    },
    restore: { title: `Restore “${s.name}”?`, message: 'It can be assigned again.', label: 'Restore', tone: 'primary', run: () => setSopArchived(actorId, s.id, false), done: 'SOP restored' },
  };

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-ink-soft">{s.description}</p>

      <div className="flex flex-wrap gap-2">
        {s.mine && (
          <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
            Edit details
          </Button>
        )}
        {s.status !== 'DRAFT' && !archived && (
          <Button variant="secondary" icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setAssigning(true)}>
            Assign to outlets
          </Button>
        )}
        {s.mine && s.currentVersion === null && (
          <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm('delete')}>
            Delete
          </Button>
        )}
        {s.mine && s.currentVersion !== null && !archived && (
          <Button variant="secondary" icon={<Archive className="h-4 w-4" />} onClick={() => setConfirm('archive')}>
            Archive
          </Button>
        )}
        {s.mine && archived && (
          <Button variant="secondary" icon={<ArchiveRestore className="h-4 w-4" />} onClick={() => setConfirm('restore')}>
            Restore
          </Button>
        )}
      </div>
      {!s.mine && <MockNote>Created by {s.owner.name}. Only they can change its tasks or publish a new version. You can assign the published version to your outlets.</MockNote>}

      {s.mine && !archived && <DraftEditor d={d} onPublish={() => setConfirm('publish')} onDiscard={() => setConfirm('discard')} />}

      <Panel title="Published versions" description="Versions are permanent. Checklists already generated keep the version they were made from.">
        {d.versions.length === 0 ? (
          <EmptyState title="Not published yet" message={s.mine ? 'Add tasks to the draft above, then publish version 1.' : undefined} />
        ) : (
          <ul className="divide-y divide-line-soft">
            {d.versions.map((v) => (
              <li key={v.version}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-canvas" onClick={() => setOpenVersion(openVersion === v.version ? null : v.version)} aria-expanded={openVersion === v.version}>
                  <span>
                    <span className="font-medium">Version {v.version}</span>
                    {v === latest && <span className="ml-2 text-xs font-medium text-success">latest</span>}
                    <span className="block text-xs text-ink-muted">
                      {formatDateTime(v.publishedAt)} by {v.publishedBy.name} · {v.tasks.length} task{v.tasks.length === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="text-xs text-primary">{openVersion === v.version ? 'Hide tasks' : 'Show tasks'}</span>
                </button>
                {openVersion === v.version && (
                  <div className="px-5 pb-4">
                    <TaskList tasks={v.tasks} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Assignments at your outlets" description="Other Admins’ outlets are shown as a count only.">
        <AssignmentTable rows={d.assignments} showSop={false} />
      </Panel>
      <MockDataNote />

      {editing && <SopDetailsModal sop={s} onClose={() => setEditing(false)} />}
      {assigning && <AssignSopModal presetSopId={s.id} onClose={() => setAssigning(false)} />}
      {confirm && (
        <ConfirmDialog
          title={actions[confirm].title}
          message={actions[confirm].message}
          confirmLabel={actions[confirm].label}
          tone={actions[confirm].tone}
          onConfirm={async () => {
            await actions[confirm].run();
            toast.show('success', actions[confirm].done);
            if (confirm === 'delete') router.push('/admin/sops');
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

function TaskList({ tasks }: { tasks: SopTaskDefinition[] }) {
  if (tasks.length === 0) return <p className="text-sm text-ink-muted">No tasks.</p>;
  return (
    <ol className="space-y-2">
      {tasks.map((t, i) => (
        <li key={t.id} className="rounded-lg border border-line px-3 py-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-ink-muted tabular-nums">{i + 1}.</span>
            <span className="font-medium">{t.title}</span>
            <span className="text-xs text-ink-muted">due {t.deadline}</span>
            {t.photoRequired && (
              <span className="flex items-center gap-1 text-xs text-ink-muted">
                <Camera className="h-3 w-3" /> photo
              </span>
            )}
          </p>
          {t.description && <p className="text-xs text-ink-soft">{t.description}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Edit the creator's draft. Saved straight to the draft; nothing is visible to outlets until published. */
function DraftEditor({ d, onPublish, onDiscard }: { d: SopDetail; onPublish(): void; onDiscard(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const s = d.sop;
  const base = d.draft ?? d.versions[0]?.tasks ?? [];
  const [form, setForm] = useState<{ index: number | null } | null>(null);

  async function save(tasks: SopTaskDefinition[]) {
    try {
      await saveSopDraft(actorId, s.id, tasks.map((t, i) => ({ ...t, order: i + 1 })));
    } catch (e) {
      toast.show('error', 'Draft not saved', messageOf(e));
      throw e;
    }
  }
  function move(i: number, by: -1 | 1) {
    const next = [...base];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    void save(next).catch(() => undefined);
  }

  const hasChanges = d.draft !== null;
  return (
    <Panel
      title={hasChanges ? (s.currentVersion ? `Draft for version ${s.currentVersion + 1}` : 'Draft (version 1)') : 'Tasks'}
      description={
        !hasChanges
          ? 'Editing a task starts a draft. Published versions don’t change.'
          : s.currentVersion === null
            ? 'Only you can see this draft. Publish version 1 to make it assignable.'
            : 'Only you see the draft. Outlets keep their current version until you publish and their Admin moves them to it.'
      }
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ index: null })}>
            Add task
          </Button>
          {hasChanges && s.currentVersion !== null && (
            <Button variant="ghost" size="sm" icon={<Undo2 className="h-4 w-4" />} onClick={onDiscard}>
              Discard draft
            </Button>
          )}
          {hasChanges && (
            <Button size="sm" icon={<Rocket className="h-4 w-4" />} onClick={onPublish} disabled={base.length === 0}>
              Publish v{(s.currentVersion ?? 0) + 1}
            </Button>
          )}
        </div>
      }
    >
      {base.length === 0 ? (
        <EmptyState title="No tasks yet" message="Add at least one task before publishing." />
      ) : (
        <ol className="divide-y divide-line-soft">
          {base.map((t, i) => (
            <li key={t.id} className="flex items-center gap-3 px-5 py-3 text-sm">
              <span className="w-5 text-ink-muted tabular-nums">{i + 1}.</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t.title}</span>
                <span className="block text-xs text-ink-muted">
                  Due {t.deadline}
                  {t.photoRequired ? ' · photo required' : ''}
                  {t.instructions.length > 0 ? ` · ${t.instructions.length} steps` : ''}
                </span>
              </span>
              <span className="flex gap-1">
                <IconBtn label={`Move ${t.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </IconBtn>
                <IconBtn label={`Move ${t.title} down`} disabled={i === base.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </IconBtn>
                <IconBtn label={`Edit ${t.title}`} onClick={() => setForm({ index: i })}>
                  <Pencil className="h-4 w-4" />
                </IconBtn>
                <IconBtn label={`Remove ${t.title}`} onClick={() => void save(base.filter((_, j) => j !== i)).catch(() => undefined)}>
                  <Trash2 className="h-4 w-4" />
                </IconBtn>
              </span>
            </li>
          ))}
        </ol>
      )}
      {form && (
        <SopTaskForm
          checklistLabel={`${s.name} (draft)`}
          note="Saved to the draft. Nothing changes for outlets until you publish."
          initial={form.index !== null ? base[form.index] : undefined}
          onClose={() => setForm(null)}
          onSave={async (input) => {
            const next = [...base];
            if (form.index === null) next.push({ ...input, id: newTaskId(), order: next.length + 1, mandatory: true });
            else next[form.index] = { ...next[form.index], ...input };
            await save(next);
          }}
        />
      )}
    </Panel>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick(): void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded-md p-1.5 text-ink-muted hover:bg-line-soft hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}

