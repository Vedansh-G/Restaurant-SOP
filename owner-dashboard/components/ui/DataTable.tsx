'use client';

import type { ReactNode } from 'react';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell(row: T): ReactNode;
  align?: 'left' | 'right' | 'center';
  className?: string;
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey(row: T): string;
  onRowClick?(row: T): void;
  /** Card layout used below the `md` breakpoint instead of a cramped table. */
  mobileCard(row: T): ReactNode;
  empty?: ReactNode;
  caption?: string;
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' };

export function DataTable<T>({ rows, columns, rowKey, onRowClick, mobileCard, empty, caption }: Props<T>) {
  if (rows.length === 0) return <>{empty}</>;

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-line bg-canvas/60">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={`whitespace-nowrap px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-ink-muted ${ALIGN[c.align ?? 'left']} ${c.className ?? ''}`}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onRowClick(row)) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                className={onRowClick ? 'cursor-pointer hover:bg-canvas focus-visible:bg-canvas' : ''}
              >
                {columns.map((c) => (
                  <td key={c.key} className={`px-4 py-3 ${ALIGN[c.align ?? 'left']} ${c.className ?? ''}`}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-line-soft md:hidden">
        {rows.map((row) => (
          <li key={rowKey(row)}>
            {onRowClick ? (
              <button onClick={() => onRowClick(row)} className="block w-full px-4 py-3 text-left active:bg-canvas">
                {mobileCard(row)}
              </button>
            ) : (
              <div className="px-4 py-3">{mobileCard(row)}</div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
