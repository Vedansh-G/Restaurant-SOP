'use client';

export interface TabDef<K extends string> {
  key: K;
  label: string;
  count?: number;
}

/** Underline tabs. Controlled; the caller decides whether the active tab lives in the URL. */
export function Tabs<K extends string>({ tabs, active, onChange, label }: { tabs: TabDef<K>[]; active: K; onChange(k: K): void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={active === t.key}
          onClick={() => onChange(t.key)}
          className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
            active === t.key ? 'border-primary text-primary' : 'border-transparent text-ink-soft hover:text-ink'
          }`}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded-full bg-line-soft px-1.5 text-xs text-ink-muted tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
