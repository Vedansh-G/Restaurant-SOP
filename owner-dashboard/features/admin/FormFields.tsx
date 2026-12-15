'use client';

import type { ReactNode } from 'react';

/** Small labelled inputs for Admin forms. Validation is done by the services; these only collect input. */

const INPUT = 'mt-1 h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

export function TextField({
  label,
  value,
  onChange,
  type = 'text',
  hint,
  placeholder,
  autoComplete,
  maxLength = 120,
  required = false,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  type?: string;
  hint?: string;
  placeholder?: string;
  autoComplete?: string;
  maxLength?: number;
  required?: boolean;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input type={type} value={value} placeholder={placeholder} autoComplete={autoComplete} maxLength={maxLength} required={required} onChange={(e) => onChange(e.target.value)} className={INPUT} />
      {hint && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}
    </label>
  );
}

export function TextAreaField({ label, value, onChange, rows = 3, placeholder }: { label: string; value: string; onChange(v: string): void; rows?: number; placeholder?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <textarea
        value={value}
        rows={rows}
        placeholder={placeholder}
        maxLength={1000}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
      />
    </label>
  );
}

export function SelectField<V extends string>({ label, value, onChange, options }: { label: string; value: V; onChange(v: V): void; options: { value: V; label: string }[] }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as V)} className={INPUT}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CheckList<V extends string>({ label, options, selected, onToggle, empty }: { label: string; options: { value: V; label: ReactNode }[]; selected: Set<V>; onToggle(v: V): void; empty?: string }) {
  return (
    <fieldset className="text-sm">
      <legend className="font-medium">{label}</legend>
      {options.length === 0 ? (
        <p className="mt-1 text-ink-muted">{empty ?? 'Nothing to choose.'}</p>
      ) : (
        <div className="mt-1 max-h-56 divide-y divide-line-soft overflow-y-auto rounded-lg border border-line">
          {options.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-canvas">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={selected.has(o.value)} onChange={() => onToggle(o.value)} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

export function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
      {error}
    </p>
  );
}

export function MockNote({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-line-soft px-3 py-2 text-xs text-ink-soft">{children}</p>;
}
