'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Overlay';
import { useToast } from '@/components/ui/Toast';
import { messageOf } from '@/features/reviews/SubmissionReview';
import { useActorId } from '@/hooks/useOrgQuery';
import type { OutletRef } from '@/services/internal/orgViews';
import {
  addSupervisorToOutlet,
  createSupervisor,
  createWorker,
  removeSupervisorFromOutlet,
  transferWorker,
  updateSupervisor,
  updateWorker,
  type WorkerInput,
} from '@/services/userService';
import type { Shift } from '@/types/model';
import { SHIFT_SHORT } from '@/utils/labels';
import { CheckList, FormError, MockNote, SelectField, TextField } from './FormFields';

/**
 * Admin dialogs for Workers and Supervisors of the Admin's own outlets. Every action goes through
 * a service that re-authorises the Admin and re-validates the input; these only collect it.
 */

const outletLabel = (o: OutletRef) => `${o.name} – ${o.area}`;
const SHIFTS: { value: Shift; label: string }[] = (['MORNING', 'EVENING', 'FULL_DAY'] as Shift[]).map((s) => ({ value: s, label: SHIFT_SHORT[s] }));

export interface WorkerFormTarget extends WorkerInput {
  id: string;
}

export function WorkerFormModal({ worker, outlets, defaultOutletId, onClose }: { worker?: WorkerFormTarget; outlets: OutletRef[]; defaultOutletId?: string; onClose(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const [form, setForm] = useState<WorkerInput>(worker ?? { name: '', email: '', phone: '', jobTitle: 'Kitchen Staff', shift: 'MORNING' });
  const [outletId, setOutletId] = useState(defaultOutletId ?? outlets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof WorkerInput>(k: K) => (v: WorkerInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (worker) await updateWorker(actorId, worker.id, form);
      else await createWorker(actorId, outletId, form);
      toast.show('success', worker ? 'Worker updated' : 'Worker added', worker ? undefined : `${form.name.trim()} is now on the outlet’s staff list.`);
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={worker ? `Edit ${worker.name}` : 'Add Worker'}
      description={worker ? 'To move them to another of your outlets, use “Transfer”.' : 'New Workers start active.'}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="worker-form" loading={busy}>
            {worker ? 'Save' : 'Add Worker'}
          </Button>
        </>
      }
    >
      <form id="worker-form" onSubmit={submit} className="space-y-4" noValidate>
        {!worker && <SelectField label="Outlet" value={outletId} onChange={setOutletId} options={outlets.map((o) => ({ value: o.id, label: outletLabel(o) }))} />}
        <TextField label="Full name" value={form.name} onChange={set('name')} autoComplete="off" />
        <TextField label="Email" type="email" value={form.email} onChange={set('email')} hint="Used to sign in. Must be unique." autoComplete="off" />
        <TextField label="Contact number" type="tel" value={form.phone} onChange={set('phone')} autoComplete="off" />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Job title" value={form.jobTitle} onChange={set('jobTitle')} />
          <SelectField label="Shift" value={form.shift} onChange={set('shift')} options={SHIFTS} />
        </div>
        {!worker && <MockNote>Mock only: no invitation is sent, and the worker app isn’t connected to this data yet, so the new Worker can’t sign in there.</MockNote>}
        <FormError error={error} />
      </form>
    </Modal>
  );
}

export function TransferWorkerModal({ worker, targets, onClose }: { worker: { id: string; name: string; outlet: OutletRef }; targets: OutletRef[]; onClose(): void }) {
  const actorId = useActorId();
  const toast = useToast();
  const [to, setTo] = useState(targets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await transferWorker(actorId, worker.id, to);
      toast.show('success', 'Worker transferred', 'Past tasks and submissions stay with the old outlet.');
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`Transfer ${worker.name}`}
      description={`Currently at ${outletLabel(worker.outlet)}.`}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!to}>
            Transfer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {targets.length === 0 ? (
          <p className="text-sm text-ink-muted">You own no other outlet to move them to.</p>
        ) : (
          <SelectField label="Move to" value={to} onChange={setTo} options={targets.map((o) => ({ value: o.id, label: outletLabel(o) }))} />
        )}
        <MockNote>Their history stays with the outlet where it happened. Only your own outlets can be chosen.</MockNote>
        <FormError error={error} />
      </div>
    </Modal>
  );
}

export function SupervisorFormModal({
  supervisor,
  outlets,
  onClose,
}: {
  supervisor?: { id: string; name: string; email: string; phone: string };
  outlets: OutletRef[];
  onClose(): void;
}) {
  const actorId = useActorId();
  const toast = useToast();
  const [form, setForm] = useState({ name: supervisor?.name ?? '', email: supervisor?.email ?? '', phone: supervisor?.phone ?? '' });
  const [chosen, setChosen] = useState<Set<string>>(new Set(outlets.length === 1 ? [outlets[0].id] : []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (supervisor) await updateSupervisor(actorId, supervisor.id, form);
      else await createSupervisor(actorId, [...chosen], form);
      toast.show('success', supervisor ? 'Supervisor updated' : 'Supervisor added', supervisor ? undefined : 'They join the review rotation of the chosen outlets from now on.');
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={supervisor ? `Edit ${supervisor.name}` : 'Add Supervisor'}
      description={supervisor ? 'Outlets are changed from the Supervisor’s page.' : 'New Supervisors start active and join the review rotation of the chosen outlets.'}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="supervisor-form" loading={busy}>
            {supervisor ? 'Save' : 'Add Supervisor'}
          </Button>
        </>
      }
    >
      <form id="supervisor-form" onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Full name" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} autoComplete="off" />
        <TextField label="Email" type="email" value={form.email} onChange={(v) => setForm((f) => ({ ...f, email: v }))} hint="Used to sign in. Must be unique." autoComplete="off" />
        <TextField label="Contact number" type="tel" value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} autoComplete="off" />
        {!supervisor && (
          <CheckList
            label="Outlets"
            options={outlets.map((o) => ({ value: o.id, label: outletLabel(o) }))}
            selected={chosen}
            onToggle={(id) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
          />
        )}
        {!supervisor && <MockNote>Mock only: no invitation is sent. The account signs in with the demo password.</MockNote>}
        <FormError error={error} />
      </form>
    </Modal>
  );
}

/** Add to one of the Admin's outlets, or remove from one (pending reviews there go back to the pool). */
export function SupervisorOutletModal({
  supervisor,
  mode,
  outlets,
  onClose,
}: {
  supervisor: { id: string; name: string };
  mode: 'add' | 'remove';
  outlets: OutletRef[];
  onClose(): void;
}) {
  const actorId = useActorId();
  const toast = useToast();
  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'add') await addSupervisorToOutlet(actorId, supervisor.id, outletId);
      else await removeSupervisorFromOutlet(actorId, supervisor.id, outletId);
      toast.show('success', mode === 'add' ? 'Outlet added' : 'Removed from outlet', mode === 'remove' ? 'Their pending reviews there went back to the outlet’s pool.' : undefined);
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={mode === 'add' ? `Add ${supervisor.name} to an outlet` : `Remove ${supervisor.name} from an outlet`}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={mode === 'remove' ? 'danger' : 'primary'} onClick={submit} loading={busy} disabled={!outletId}>
            {mode === 'add' ? 'Add' : 'Remove'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {outlets.length === 0 ? (
          <p className="text-sm text-ink-muted">{mode === 'add' ? 'They already work at all of your outlets.' : 'They don’t work at any of your outlets.'}</p>
        ) : (
          <SelectField label="Outlet" value={outletId} onChange={setOutletId} options={outlets.map((o) => ({ value: o.id, label: outletLabel(o) }))} />
        )}
        {mode === 'remove' && <MockNote>Pending reviews assigned to them at this outlet return to the outlet’s unassigned pool. Their completed reviews keep their name.</MockNote>}
        <FormError error={error} />
      </div>
    </Modal>
  );
}
