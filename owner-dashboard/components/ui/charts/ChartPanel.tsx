'use client';

import { BarChart3, Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Panel } from '@/components/layout/PageHeader';

export interface ChartTable {
  columns: string[];
  rows: (string | number)[][];
}

/**
 * A panel holding one chart, with a "Table" toggle that shows the same numbers as a table —
 * the accessible twin of every chart (values are never only in a tooltip).
 */
export function ChartPanel({
  title,
  description,
  table,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  table: ChartTable;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Panel
      title={title}
      description={description}
      actions={
        <div className="inline-flex rounded-lg bg-line-soft p-0.5 text-xs" role="group" aria-label={`${title}: view as`}>
          {[
            { v: false, label: 'Chart', icon: BarChart3 },
            { v: true, label: 'Table', icon: Table2 },
          ].map((o) => (
            <button
              key={o.label}
              onClick={() => setAsTable(o.v)}
              aria-pressed={asTable === o.v}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium ${asTable === o.v ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
            >
              <o.icon className="h-3.5 w-3.5" />
              {o.label}
            </button>
          ))}
        </div>
      }
    >
      {asTable ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-canvas">
              <tr>
                {table.columns.map((c, i) => (
                  <th key={c} scope="col" className={`px-4 py-2 text-xs font-medium uppercase tracking-wide text-ink-muted ${i ? 'text-right' : 'text-left'}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j} className={`px-4 py-2 ${j ? 'text-right tabular-nums' : ''}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-2 pt-4 pb-2 sm:px-4">{children}</div>
      )}
      {footer && <div className="border-t border-line px-4 py-2.5 text-xs text-ink-muted">{footer}</div>}
    </Panel>
  );
}

/** Legend row: colour swatch + label (+ optional value), text in ink tokens, never the series colour. */
export function Legend({ items }: { items: { label: string; color: string; value?: ReactNode }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 px-2 text-xs text-ink-soft">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
          {i.value !== undefined && <span className="font-medium text-ink tabular-nums">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Tooltip body shared by all charts. */
export function TooltipCard({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-36 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-ink">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4 text-ink-soft">
          <span className="flex items-center gap-1.5">
            {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} aria-hidden />}
            {r.label}
          </span>
          <span className="font-medium text-ink tabular-nums">{r.value}</span>
        </p>
      ))}
    </div>
  );
}
