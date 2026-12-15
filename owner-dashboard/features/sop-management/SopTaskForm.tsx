'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Overlay';
import type { SopTaskInput } from '@/services/sopService';
import type { SopTemplateTask } from '@/types/domain';

interface Props {
  checklistLabel: string;
  initial?: SopTemplateTask;
  onSave(input: SopTaskInput): Promise<void>;
  onClose(): void;
  /** Shown under the title. Defaults to the v1 wording. */
  note?: string;
}

const inputCls =
  'block w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

export function SopTaskForm({ checklistLabel, initial, onSave, onClose, note = 'Applies to checklists generated from tomorrow.' }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [instructions, setInstructions] = useState(initial?.instructions.join('\n') ?? '');
  const [photoRequired, setPhotoRequired] = useState(initial?.photoRequired ?? true);
  const [deadline, setDeadline] = useState(initial?.deadline ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  function validate() {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = 'Give the task a short title.';
    else if (title.trim().length > 80) e.title = 'Keep the title under 80 characters.';
    if (!description.trim()) e.description = 'Add a one-line description workers will see.';
    if (!/^\d{2}:\d{2}$/.test(deadline)) e.deadline = 'Set the time this task is due.';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim(),
        instructions: instructions
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        photoRequired,
        deadline,
      });
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save the task.');
      setSaving(false);
    }
  }

  const field = (name: string) => (errors[name] ? <p className="mt-1 text-xs text-danger">{errors[name]}</p> : null);

  return (
    <Modal
      title={initial ? 'Edit task' : `Add task to ${checklistLabel}`}
      description={note}
      onClose={saving ? () => undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="sop-task-form" loading={saving}>
            {initial ? 'Save changes' : 'Add task'}
          </Button>
        </>
      }
    >
      <form id="sop-task-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="t-title" className="mb-1 block text-sm font-medium">
            Title
          </label>
          <input id="t-title" className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Clean exhaust hood" autoFocus />
          {field('title')}
        </div>
        <div>
          <label htmlFor="t-desc" className="mb-1 block text-sm font-medium">
            Description
          </label>
          <input id="t-desc" className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One line shown under the title" />
          {field('description')}
        </div>
        <div>
          <label htmlFor="t-steps" className="mb-1 block text-sm font-medium">
            Instructions <span className="font-normal text-ink-muted">(one step per line, optional)</span>
          </label>
          <textarea id="t-steps" rows={4} className={inputCls} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="t-deadline" className="mb-1 block text-sm font-medium">
              Deadline
            </label>
            <input id="t-deadline" type="time" className={inputCls} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            {field('deadline')}
          </div>
          <div>
            <span className="mb-1 block text-sm font-medium">Photo proof</span>
            <label className="flex h-[38px] cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={photoRequired} onChange={(e) => setPhotoRequired(e.target.checked)} className="h-4 w-4 accent-[var(--color-primary)]" />
              Required
            </label>
          </div>
        </div>
        {saveError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{saveError}</p>}
      </form>
    </Modal>
  );
}
