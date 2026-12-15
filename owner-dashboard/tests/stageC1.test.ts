import { afterEach, describe, expect, it } from 'vitest';
import { listActivity } from '@/services/activityService';
import { getComplianceReport } from '@/services/reportService';
import { adminOutletIds } from '@/services/rules/access';
import { NotFoundError } from '@/services/rules/errors';
import { orgState, resetOrgData } from '@/services/server/orgStore';
import { presetRange } from '@/services/reportRange';
import { buildComplianceReportCsv, REPORT_CSV_HEADERS, reportCsvRows } from '@/features/reports/reportCsv';
import { escapeCsvCell, serializeCsv } from '@/utils/csv';

afterEach(() => resetOrgData());

describe('Stage C1 CSV export', () => {
  it('quotes CSV metacharacters and preserves CR/LF within fields', () => {
    expect(serializeCsv(['Name', 'Note'], [['A, B', 'said "hello"\r\nnext line']])).toBe(
      '"Name","Note"\r\n"A, B","said ""hello""\r\nnext line"',
    );
  });

  it('protects formula-like text without altering negative numeric values', () => {
    expect(escapeCsvCell('=1+1')).toBe('"\'=1+1"');
    expect(escapeCsvCell('\t@SUM(A1:A2)')).toBe('"\'\t@SUM(A1:A2)"');
    expect(escapeCsvCell('\uFEFF=1+1')).toBe('"\'\uFEFF=1+1"');
    expect(escapeCsvCell(-42)).toBe('-42');
    expect(escapeCsvCell(0)).toBe('0');
  });

  it('exports headers for an empty dataset', () => {
    expect(serializeCsv(['Section', 'Value'], [])).toBe('"Section","Value"');
  });

  it('exports the Owner-wide report DTO and the Admin-scoped report DTO', async () => {
    const range = presetRange('7d');
    const ownerReport = await getComplianceReport('usr-owner', range);
    expect(ownerReport.outlets).toHaveLength(20);
    expect(ownerReport.admins.length).toBeGreaterThan(0);
    expect(ownerReport.counts.admins).toBeGreaterThan(0);
    const ownerCsv = buildComplianceReportCsv(ownerReport, 'OWNER');
    expect(ownerCsv.split('\r\n')[0]).toBe(REPORT_CSV_HEADERS.map((header) => `"${header}"`).join(','));
    expect(ownerCsv).toContain(`"From","${range.from}"`);
    expect(ownerCsv).toContain('"Admin performance"');

    const state = orgState();
    const myOutlets = new Set(adminOutletIds(state, 'adm-01'));
    const myOutletLabels = new Set([...myOutlets].map((id) => {
      const outlet = state.outlets.get(id)!;
      return `${outlet.name} – ${outlet.area}`;
    }));
    const adminReport = await getComplianceReport('adm-01', range);
    expect(adminReport.outlets.length).toBeGreaterThan(0);
    expect(adminReport.outlets.every((outlet) => myOutlets.has(outlet.id))).toBe(true);
    expect(adminReport.counts.admins).toBe(0);

    const rows = reportCsvRows(adminReport, 'ADMIN');
    const outletRows = rows.filter((row) => row[0] === 'Outlet-wise compliance' || row[0] === 'Outlets needing attention');
    expect(outletRows.every((row) => myOutletLabels.has(String(row[3])))).toBe(true);
    const foreignOutletId = [...state.outlets.keys()].find((id) => !myOutlets.has(id))!;
    const foreignOutletName = state.outlets.get(foreignOutletId)!.name;
    expect(buildComplianceReportCsv(adminReport, 'ADMIN')).not.toContain(foreignOutletName);
    expect(buildComplianceReportCsv(adminReport, 'ADMIN')).not.toContain('"Admin performance"');
    await expect(getComplianceReport('adm-01', range, foreignOutletId)).rejects.toBeInstanceOf(NotFoundError);

    const ownerOutletReport = await getComplianceReport('usr-owner', range, [...myOutlets][0]);
    expect(ownerOutletReport.counts.outlets).toBe(1);
    expect(ownerOutletReport.admins).toHaveLength(1);
    expect(ownerOutletReport.counts.admins).toBe(1);
    expect(buildComplianceReportCsv(ownerOutletReport, 'OWNER')).toContain('"Admin performance"');
  }, 30_000);

  it('uses the selected dates when calculating the exported report', async () => {
    const range = presetRange('yesterday');
    const report = await getComplianceReport('usr-owner', range);
    const expectedScheduled = [...orgState().tasks.values()].filter((task) => task.date >= range.from && task.date <= range.to).length;
    expect(report.stats.scheduled).toBe(expectedScheduled);
    expect(buildComplianceReportCsv(report, 'OWNER')).toContain(`"From","${range.from}"`);
  }, 30_000);
});

describe('Stage C1 Owner and Admin activity access', () => {
  it('returns all organization activity to the Owner and applies date filters', async () => {
    const state = orgState();
    const today = new Date().toISOString().slice(0, 10);
    const all = await listActivity('usr-owner', { limit: 100_000 });
    expect(all.total).toBe(state.activity.length);
    expect(all.entries.length).toBe(state.activity.length);

    const todayOnly = await listActivity('usr-owner', { from: today, to: today, limit: 100_000 });
    expect(todayOnly.entries.every((entry) => entry.at.slice(0, 10) === today)).toBe(true);
    expect(todayOnly.total).toBe(state.activity.filter((entry) => entry.at.slice(0, 10) === today).length);
  }, 30_000);

  it('keeps Admin activity within own actions and currently owned outlets', async () => {
    const state = orgState();
    const mine = new Set(adminOutletIds(state, 'adm-01'));
    const activity = await listActivity('adm-01', { limit: 100_000 });
    expect(
      activity.entries.every((entry) => entry.actor.id === 'adm-01' || (!!entry.outlet && mine.has(entry.outlet.id))),
    ).toBe(true);

    const foreignOutletId = [...state.outlets.keys()].find((id) => !mine.has(id))!;
    await expect(listActivity('adm-01', { outletId: foreignOutletId })).rejects.toBeInstanceOf(NotFoundError);
  }, 30_000);
});
