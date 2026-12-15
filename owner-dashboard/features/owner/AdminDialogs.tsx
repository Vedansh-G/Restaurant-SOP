'use client';

import { ArrowRight, Check, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Overlay';
import { TableSkeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useActorId } from '@/hooks/useOrgQuery';
import { assignOutlets, createAdmin, releaseOutlet, setAdminStatus, updateAdmin, type AdminProfileInput } from '@/services/adminService';
import type { OutletRef, Ref } from '@/services/internal/orgViews';
import { listOutletHolders, type OutletHolder } from '@/services/orgOutletService';
import { DomainError } from '@/services/rules/errors';

/**
 * Owner actions on Admin accounts. Every action calls a service that re-authorises the Owner and
 * re-validates against the current data; these dialogs only collect input and show the outcome.
 */

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.';
}

// ---------- create / edit ----------

export interface AdminFormTarget {
  id: string;
  name: string;
  email: string;
  phone: string;
}

export function AdminFormModal({ admin, onClose, onSaved }: { admin?: AdminFormTarget; onClose(): void; onSaved?(id: string): void }) {
  const actor = useActorId();
  const toast = useToast();
  const [form, setForm] = useState<AdminProfileInput>({ name: admin?.name ?? '', email: admin?.email ?? '', phone: admin?.phone ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (admin) {
        await updateAdmin(actor, admin.id, form);
        toast.show('success', 'Admin updated', form.name);
        onSaved?.(admin.id);
      } else {
        const id = await createAdmin(actor, form);
        toast.show('success', 'Admin created', `${form.name} can now be given outlets.`);
        onSaved?.(id);
      }
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  const field = (key: keyof AdminProfileInput, label: string, type: string, autoComplete: string, hint?: string) => (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input
        type={type}
        required
        value={form[key]}
        autoComplete={autoComplete}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-3 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
      />
      {hint && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}
    </label>
  );

  return (
    <Modal
      title={admin ? `Edit ${admin.name}` : 'Create Admin'}
      description={admin ? 'Outlets are changed with “Assign outlets”.' : 'New Admins start active with no outlets.'}
      onClose={busy ? () => undefined : onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="admin-form" loading={busy}>
            {admin ? 'Save changes' : 'Create Admin'}
          </Button>
        </>
      }
    >
      <form id="admin-form" onSubmit={submit} className="space-y-4" noValidate>
        {field('name', 'Full name', 'text', 'name')}
        {field('email', 'Email', 'email', 'email', 'Used to sign in. Must be unique.')}
        {field('phone', 'Contact number', 'tel', 'tel')}
        {!admin && <p className="rounded-lg bg-line-soft px-3 py-2 text-xs text-ink-soft">Mock only: no invitation email is sent. The account signs in with the demo password.</p>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

// ---------- exclusive outlet picker ----------

/**
 * Lists every outlet with its current Admin. Picking an outlet held by someone else is a *move*,
 * confirmed explicitly — two Admins can never hold the same outlet.
 */
export function OutletPickerModal({ admin, onClose }: { admin: Ref; onClose(): void }) {
  const actor = useActorId();
  const toast = useToast();
  const [holders, setHolders] = useState<OutletHolder[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [step, setStep] = useState<'pick' | 'confirm'>('pick');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useMemo(
    () => () =>
      listOutletHolders(actor)
        .then(setHolders)
        .catch((e) => setError(messageOf(e))),
    [actor],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const changes = (holders ?? []).filter((o) => selected.has(o.id));
  const moves = changes.filter((o) => o.holder);
  const fresh = changes.filter((o) => !o.holder);
  const needle = search.trim().toLowerCase();
  const visible = (holders ?? []).filter((o) => !needle || `${o.name} ${o.area} ${o.city} ${o.holder?.name ?? ''}`.toLowerCase().includes(needle));

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const expected = Object.fromEntries(changes.map((o) => [o.id, o.holder?.id ?? null]));
      await assignOutlets(actor, admin.id, changes.map((o) => o.id), expected);
      toast.show(
        'success',
        `${changes.length} outlet${changes.length > 1 ? 's' : ''} assigned to ${admin.name}`,
        moves.length ? `${[...new Set(moves.map((m) => m.holder!.name))].join(', ')} lost access immediately.` : undefined,
      );
      onClose();
    } catch (e) {
      setBusy(false);
      setError(messageOf(e));
      if (e instanceof DomainError && e.code === 'STALE_OWNERSHIP') {
        setStep('pick');
        setSelected(new Set());
        void load();
      }
    }
  }

  return (
    <Modal
      title={step === 'pick' ? `Assign outlets to ${admin.name}` : 'Confirm outlet changes'}
      description={step === 'pick' ? 'Each outlet has one Admin. Choosing an outlet held by another Admin moves it.' : undefined}
      onClose={busy ? () => undefined : onClose}
      footer={
        step === 'pick' ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={changes.length === 0} onClick={() => setStep('confirm')}>
              Review {changes.length || ''} change{changes.length === 1 ? '' : 's'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => setStep('pick')} disabled={busy}>
              Back
            </Button>
            <Button variant={moves.length ? 'danger' : 'primary'} onClick={confirm} loading={busy}>
              {moves.length ? `Move ${moves.length === changes.length ? '' : 'and assign '}outlets` : 'Assign outlets'}
            </Button>
          </>
        )
      }
    >
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {!holders ? (
        <TableSkeleton rows={6} />
      ) : step === 'pick' ? (
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search outlet, city or Admin…"
              aria-label="Search outlets"
              className="h-10 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm outline-none focus:border-primary"
            />
          </div>
          <ul className="max-h-[50vh] divide-y divide-line-soft overflow-y-auto rounded-xl border border-line">
            {visible.map((o) => {
              const own = o.holder?.id === admin.id;
              const checked = own || selected.has(o.id);
              return (
                <li key={o.id}>
                  <label className={`flex items-center gap-3 px-3 py-2.5 text-sm ${own ? 'cursor-default bg-canvas/60' : 'cursor-pointer hover:bg-canvas'}`}>
                    <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={checked} disabled={own} onChange={() => toggle(o.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{o.name}</span> <span className="text-ink-muted">– {o.area}</span>
                      <span className="block text-xs text-ink-muted">{o.city}</span>
                    </span>
                    {own ? (
                      <span className="text-xs font-medium text-success">Already {admin.name.split(' ')[0]}’s</span>
                    ) : o.holder ? (
                      <span className={`text-xs ${selected.has(o.id) ? 'font-medium text-danger' : 'text-ink-soft'}`}>Held by {o.holder.name}</span>
                    ) : (
                      <span className="text-xs font-medium text-warning">Unassigned</span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-ink-muted">To take an outlet away without giving it to someone else, use “Release” on the Admin’s page.</p>
        </div>
      ) : (
        <ConfirmList admin={admin} moves={moves} fresh={fresh} />
      )}
    </Modal>
  );
}

function ConfirmList({ admin, moves, fresh }: { admin: Ref; moves: OutletHolder[]; fresh: OutletHolder[] }) {
  return (
    <div className="space-y-4 text-sm">
      {moves.length > 0 && (
        <section>
          <h3 className="font-medium">Moves</h3>
          <ul className="mt-2 space-y-2">
            {moves.map((o) => (
              <li key={o.id} className="rounded-lg border border-danger/20 bg-danger-soft/50 px-3 py-2">
                Move <b>{o.name} – {o.area}</b> from <b>{o.holder!.name}</b> <ArrowRight className="inline h-3.5 w-3.5" /> <b>{admin.name}</b>?{' '}
                <span className="text-ink-soft">{o.holder!.name} loses access immediately; history is kept.</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {fresh.length > 0 && (
        <section>
          <h3 className="font-medium">New assignments</h3>
          <ul className="mt-2 space-y-1.5">
            {fresh.map((o) => (
              <li key={o.id} className="flex items-center gap-2">
                <Check className="h-4 w-4 text-success" />
                {o.name} – {o.area} <span className="text-ink-muted">(currently unassigned)</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-ink-muted">If any of these outlets changes hands before you confirm, nothing is applied and you’ll be asked to review again.</p>
    </div>
  );
}

// ---------- release ----------

export function ReleaseOutletDialog({ admin, outlet, onClose }: { admin: Ref; outlet: OutletRef; onClose(): void }) {
  const actor = useActorId();
  const toast = useToast();
  return (
    <ConfirmDialog
      title="Release outlet?"
      message={
        <>
          Release <b>{outlet.name} – {outlet.area}</b> from <b>{admin.name}</b>? It will have no Admin until you assign one. {admin.name} loses access immediately; history is kept.
        </>
      }
      confirmLabel="Release outlet"
      onConfirm={async () => {
        await releaseOutlet(actor, outlet.id);
        toast.show('success', `${outlet.name} – ${outlet.area} released`, 'It now shows as unassigned on the overview.');
      }}
      onClose={onClose}
    />
  );
}

// ---------- activate / deactivate ----------

export function AdminStatusDialog({ admin, activate, ownedOutlets, onClose }: { admin: Ref; activate: boolean; ownedOutlets: number; onClose(): void }) {
  const actor = useActorId();
  const toast = useToast();

  if (!activate && ownedOutlets > 0) {
    return (
      <Modal title={`Can’t deactivate ${admin.name} yet`} onClose={onClose} size="sm" footer={<Button onClick={onClose}>OK</Button>}>
        <p className="text-sm text-ink-soft">
          {admin.name} still owns {ownedOutlets} outlet{ownedOutlets > 1 ? 's' : ''}. Move them to another Admin or release them first, so no outlet is left managed by an inactive account.
        </p>
      </Modal>
    );
  }

  return (
    <ConfirmDialog
      title={activate ? `Activate ${admin.name}?` : `Deactivate ${admin.name}?`}
      message={activate ? 'They can sign in again. They have no outlets until you assign some.' : 'They lose access immediately, including pages they already have open, and can’t sign in. Their past actions stay in the activity log.'}
      confirmLabel={activate ? 'Activate' : 'Deactivate'}
      tone={activate ? 'primary' : 'danger'}
      onConfirm={async () => {
        await setAdminStatus(actor, admin.id, activate);
        toast.show('success', activate ? `${admin.name} activated` : `${admin.name} deactivated`);
      }}
      onClose={onClose}
    />
  );
}
