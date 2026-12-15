'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from 'recharts';

type TipProps = TooltipContentProps<TooltipValueType, string | number>;
import { AXIS_TICK, CHROME, shortDate } from './chartTheme';
import { Legend, TooltipCard } from './ChartPanel';

/**
 * Thin wrappers over Recharts with the dashboard's chart conventions: one y-axis, hairline grid,
 * 2px lines, rounded bar ends, a 2px surface gap between bars/segments, hover tooltips, and a
 * legend whenever there are two or more series.
 */

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
}

type Datum = Record<string, string | number | null>;

const fmt = (v: unknown, unit: string) => (v === null || v === undefined ? 'N/A' : `${v}${unit}`);

// ---------- line (trend over time) ----------

export function TrendLineChart({
  data,
  series,
  unit = '',
  yMax,
  height = 240,
  thresholds = [],
}: {
  data: Datum[];
  series: SeriesDef[];
  unit?: string;
  yMax?: number;
  height?: number;
  thresholds?: { y: number; label: string }[];
}) {
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
            <CartesianGrid stroke={CHROME.grid} vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS_TICK} axisLine={{ stroke: CHROME.axis }} tickLine={false} minTickGap={24} />
            <YAxis domain={[0, yMax ?? 'auto']} tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={(v: number) => `${v}${unit}`} width={48} allowDecimals={false} />
            {thresholds.map((t) => (
              <ReferenceLine key={t.y} y={t.y} stroke={CHROME.axis} label={{ value: t.label, position: 'insideTopRight', fill: CHROME.tick, fontSize: 11 }} />
            ))}
            <Tooltip
              cursor={{ stroke: CHROME.axis }}
              content={({ active, payload, label }: TipProps) =>
                active && payload?.length ? (
                  <TooltipCard title={shortDate(String(label))} rows={series.map((s) => ({ label: s.label, color: s.color, value: fmt(payload[0].payload[s.key], unit) }))} />
                ) : null
              }
            />
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                dot={data.length <= 14 ? { r: 3, strokeWidth: 0, fill: s.color } : false}
                activeDot={{ r: 5, stroke: CHROME.surface, strokeWidth: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />}
    </div>
  );
}

// ---------- grouped bars over time ----------

export function GroupedBarChart({ data, series, unit = '', yMax, height = 240 }: { data: Datum[]; series: SeriesDef[]; unit?: string; yMax?: number; height?: number }) {
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid stroke={CHROME.grid} vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS_TICK} axisLine={{ stroke: CHROME.axis }} tickLine={false} minTickGap={16} />
            <YAxis domain={[0, yMax ?? 'auto']} tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={(v: number) => `${v}${unit}`} width={48} allowDecimals={false} />
            <Tooltip
              cursor={{ fill: CHROME.grid }}
              content={({ active, payload, label }: TipProps) =>
                active && payload?.length ? (
                  <TooltipCard title={shortDate(String(label))} rows={series.map((s) => ({ label: s.label, color: s.color, value: fmt(payload[0].payload[s.key], unit) }))} />
                ) : null
              }
            />
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
    </div>
  );
}

// ---------- horizontal bars (ranking) ----------

export interface RankedBar {
  id: string;
  label: string;
  value: number;
}

export function RankedBarChart({
  data,
  color,
  unit = '',
  max,
  thresholds = [],
  onSelect,
}: {
  data: RankedBar[];
  color: string;
  unit?: string;
  max?: number;
  thresholds?: { x: number; label: string }[];
  onSelect?(id: string): void;
}) {
  const height = Math.max(120, data.length * 28 + 52);
  const labelWidth = Math.min(240, Math.max(80, ...data.map((d) => d.label.length * 7 + 8)));
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 20, right: 24, bottom: 0, left: 4 }} barCategoryGap={4}>
          <CartesianGrid stroke={CHROME.grid} horizontal={false} />
          <XAxis type="number" domain={[0, max ?? 'auto']} tick={AXIS_TICK} axisLine={{ stroke: CHROME.axis }} tickLine={false} tickFormatter={(v: number) => `${v}${unit}`} />
          <YAxis type="category" dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} width={labelWidth} interval={0} />
          {thresholds.map((t) => (
            <ReferenceLine key={t.x} x={t.x} stroke={CHROME.tick} strokeOpacity={0.6} label={{ value: t.label, position: 'top', fill: CHROME.tick, fontSize: 11 }} />
          ))}
          <Tooltip
            cursor={{ fill: CHROME.grid }}
            content={({ active, payload }: TipProps) =>
              active && payload?.length ? <TooltipCard title={String(payload[0].payload.label)} rows={[{ label: 'Value', value: fmt(payload[0].payload.value, unit) }]} /> : null
            }
          />
          <Bar
            dataKey="value"
            fill={color}
            radius={[0, 4, 4, 0]}
            maxBarSize={16}
            isAnimationActive={false}
            onClick={onSelect ? (d: { payload?: RankedBar }) => d.payload && onSelect(d.payload.id) : undefined}
            cursor={onSelect ? 'pointer' : undefined}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- donut (part-to-whole, â‰¤ 6 segments) ----------

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function DonutChart({ segments, centerLabel, centerValue }: { segments: Segment[]; centerLabel: string; centerValue: string }) {
  const total = segments.reduce((n, s) => n + s.value, 0);
  const shown = segments.filter((s) => s.value > 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative h-48 w-48 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={shown.length ? shown : [{ key: 'none', label: 'Nothing due', value: 1, color: CHROME.grid }]}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={shown.length > 1 ? 1.5 : 0}
              stroke={CHROME.surface}
              strokeWidth={2}
              isAnimationActive={false}
            >
              {(shown.length ? shown : [{ key: 'none', color: CHROME.grid }]).map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
            {shown.length > 0 && (
              <Tooltip
                content={({ active, payload }: TipProps) => {
                  if (!active || !payload?.length) return null;
                  const s = payload[0].payload as Segment;
                  return <TooltipCard title={s.label} rows={[{ label: 'Tasks', value: `${s.value} (${Math.round((s.value / total) * 100)}%)`, color: s.color }]} />;
                }}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold">{centerValue}</span>
          <span className="text-xs text-ink-muted">{centerLabel}</span>
        </div>
      </div>
      <ul className="w-full space-y-1.5 text-sm">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color }} aria-hidden />
            <span className="text-ink-soft">{s.label}</span>
            <span className="ml-auto font-medium tabular-nums">{s.value}</span>
            <span className="w-10 text-right text-xs text-ink-muted tabular-nums">{total ? `${Math.round((s.value / total) * 100)}%` : 'â€”'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
