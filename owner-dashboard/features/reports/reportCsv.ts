import type { ComplianceReport } from '@/services/reportService';
import { serializeCsv, type CsvValue } from '@/utils/csv';
import { CHECKLIST_LABEL } from '@/utils/labels';

export const REPORT_CSV_HEADERS = [
  'Section',
  'Name',
  'Date',
  'Outlet',
  'Checklist type',
  'Metric',
  'Value',
  'Details',
] as const;

type ReportRole = 'OWNER' | 'ADMIN';
type CsvRow = CsvValue[];

const RISK_ORDER = ['CRITICAL', 'NEEDS_ATTENTION', 'ON_TRACK', 'NO_DATA'] as const;
const RISK_LABEL: Record<(typeof RISK_ORDER)[number], string> = {
  CRITICAL: 'Critical',
  NEEDS_ATTENTION: 'Needs attention',
  ON_TRACK: 'On track',
  NO_DATA: 'N/A',
};

function complianceValue(value: number | null): number | string {
  return value === null ? 'N/A' : value;
}

export function reportCsvRows(report: ComplianceReport, role: ReportRole): CsvRow[] {
  const rows: CsvRow[] = [];
  const add = (
    section: string,
    name: string,
    metric: string,
    value: CsvValue,
    details = '',
    date = '',
    outlet = '',
    checklistType = '',
  ) => rows.push([section, name, date, outlet, checklistType, metric, value, details]);

  add('Report', 'Active filters', 'From', report.range.from);
  add('Report', 'Active filters', 'To', report.range.to);
  add('Report', 'Trend chart', 'From', report.trendRange.from);
  add('Report', 'Trend chart', 'To', report.trendRange.to);

  add('Overview', 'Outlets', 'Count', report.counts.outlets);
  if (role === 'OWNER') add('Overview', 'Active Admins', 'Count', report.counts.admins);
  else add('Overview', 'Unassigned review pool', 'Count', report.pending.pool);
  add('Overview', 'Active Supervisors', 'Count', report.counts.supervisors);
  add('Overview', 'Active Workers', 'Count', report.counts.workers);
  if (role === 'OWNER') add('Overview', 'Unassigned outlets', 'Count', report.counts.unassignedOutlets);

  const stats = report.stats;
  add('Task summary', 'All tasks', 'Scheduled', stats.scheduled);
  add('Task summary', 'All tasks', 'Due', stats.due);
  add('Task summary', 'All tasks', 'Not yet due', stats.scheduled - stats.due);
  add('Task summary', 'All tasks', 'Approved', stats.approvedOnTime + stats.approvedLate);
  add('Task summary', 'All tasks', 'Approved on time', stats.approvedOnTime);
  add('Task summary', 'All tasks', 'Approved late', stats.approvedLate);
  add('Task summary', 'All tasks', 'Awaiting review', stats.awaitingReview);
  add('Task summary', 'All tasks', 'Waiting for sync (subset of awaiting review)', stats.awaitingSync);
  add('Task summary', 'All tasks', 'Rejected', stats.rejected);
  add('Task summary', 'All tasks', 'Not submitted', stats.notSubmitted);
  add('Task summary', 'All tasks', 'Overdue', stats.overdue);
  add('Task summary', 'All tasks', 'Compliance (%)', complianceValue(stats.compliance));

  add('Pending reviews', 'All outlets', 'With Supervisors', report.pending.assigned);
  add('Pending reviews', 'All outlets', 'Overdue reviews', report.pending.overdue);
  add('Pending reviews', 'All outlets', 'Unassigned pool', report.pending.pool);

  for (const point of report.trend) {
    add('Compliance trend', 'All outlets', 'Compliance (%)', complianceValue(point.compliance), '', point.date);
    add('Compliance trend', 'All outlets', 'Tasks due', point.due, '', point.date);
    add('Checklist type trend', 'Start of Day', 'Compliance (%)', complianceValue(point.sod), '', point.date, '', CHECKLIST_LABEL.START_OF_DAY);
    add('Checklist type trend', 'End of Day', 'Compliance (%)', complianceValue(point.eod), '', point.date, '', CHECKLIST_LABEL.END_OF_DAY);
  }

  const outcomes = [
    ['Approved on time', stats.approvedOnTime],
    ['Awaiting review', stats.awaitingReview],
    ['Approved late', stats.approvedLate],
    ['Rejected', stats.rejected],
    ['Not submitted', stats.notSubmitted],
  ] as const;
  for (const [label, count] of outcomes) {
    add('Task status distribution', label, 'Tasks', count, stats.due ? `${Math.round((count / stats.due) * 100)}% of due tasks` : '—');
  }

  for (const risk of RISK_ORDER) {
    const outlets = report.outlets
      .filter((outlet) => outlet.band === risk)
      .sort((a, b) => (a.stats.compliance ?? 0) - (b.stats.compliance ?? 0));
    if (risk === 'NO_DATA' && outlets.length === 0) continue;
    add('Outlet risk overview', RISK_LABEL[risk], 'Outlet count', outlets.length, outlets.map((o) => `${o.name} – ${o.area}`).join('; '));
  }

  const rankedOutlets = report.outlets.filter((o) => o.stats.compliance !== null).sort((a, b) => a.stats.compliance! - b.stats.compliance!);
  const noDataOutlets = report.outlets.filter((o) => o.stats.compliance === null);
  for (const outlet of [...rankedOutlets, ...noDataOutlets]) {
    const name = `${outlet.name} – ${outlet.area}`;
    add('Outlet-wise compliance', name, 'Compliance (%)', complianceValue(outlet.stats.compliance), '', '', name);
    add('Outlet-wise compliance', name, 'Due', outlet.stats.due, '', '', name);
    add('Outlet-wise compliance', name, 'Approved on time', outlet.stats.approvedOnTime, '', '', name);
  }

  const attentionOutlets = [...report.outlets].sort(
    (a, b) => (a.stats.compliance ?? 1000) - (b.stats.compliance ?? 1000) || b.stats.overdue - a.stats.overdue,
  );
  for (const outlet of attentionOutlets) {
    const name = `${outlet.name} – ${outlet.area}`;
    add('Outlets needing attention', name, 'Admin', outlet.admin?.name ?? 'Unassigned', '', '', name);
    add('Outlets needing attention', name, 'Supervisors', outlet.supervisors, '', '', name);
    add('Outlets needing attention', name, 'Workers', outlet.workers, '', '', name);
    add('Outlets needing attention', name, 'Compliance (%)', complianceValue(outlet.stats.compliance), '', '', name);
    add('Outlets needing attention', name, 'Overdue', outlet.stats.overdue, '', '', name);
    add('Outlets needing attention', name, 'Rejected', outlet.stats.rejected, '', '', name);
    add('Outlets needing attention', name, 'Pending reviews', outlet.pending.assigned, '', '', name);
    add('Outlets needing attention', name, 'Unassigned pool', outlet.pending.pool, '', '', name);
    add('Outlets needing attention', name, 'Risk', RISK_LABEL[outlet.band], '', '', name);
  }

  if (role === 'OWNER') {
    for (const admin of report.admins) {
      const name = admin.name;
      add('Admin performance', name, 'Status', admin.status, admin.status === 'ACTIVE' ? admin.email : '');
      add('Admin performance', name, 'Outlets', admin.outlets.length, admin.outlets.map((o) => `${o.name} – ${o.area}`).join('; '));
      add('Admin performance', name, 'Supervisors', admin.supervisors);
      add('Admin performance', name, 'Workers', admin.workers);
      add('Admin performance', name, 'Compliance (%)', complianceValue(admin.stats.compliance));
      add('Admin performance', name, 'Overdue', admin.stats.overdue);
      add('Admin performance', name, 'Pending reviews', admin.pending.assigned + admin.pending.pool);
    }
  }

  const supervisors = [...report.supervisors]
    .sort(
      (a, b) =>
        b.pending.overdue - a.pending.overdue ||
        b.pending.assigned - a.pending.assigned ||
        (b.review.avgReviewMinutes ?? 0) - (a.review.avgReviewMinutes ?? 0),
    )
    .slice(0, 10);
  for (const supervisor of supervisors) {
    add('Supervisor performance', supervisor.name, 'Outlets', supervisor.outlets.length, supervisor.outlets.map((o) => `${o.name} – ${o.area}`).join('; '));
    add('Supervisor performance', supervisor.name, 'Reviews', supervisor.review.reviewed);
    add('Supervisor performance', supervisor.name, 'Approved', supervisor.review.approved);
    add('Supervisor performance', supervisor.name, 'Rejected', supervisor.review.rejected);
    add('Supervisor performance', supervisor.name, 'Pending', supervisor.pending.assigned);
    add('Supervisor performance', supervisor.name, 'Overdue', supervisor.pending.overdue);
    add('Supervisor performance', supervisor.name, 'Average review time (minutes)', supervisor.review.avgReviewMinutes ?? 'N/A');
  }

  for (const sop of report.bySop.filter((item) => item.stats.due > 0)) {
    add('Compliance by SOP', sop.sopName, 'Due', sop.stats.due, '', '', '', CHECKLIST_LABEL[sop.checklistType]);
    add('Compliance by SOP', sop.sopName, 'Compliance (%)', complianceValue(sop.stats.compliance), '', '', '', CHECKLIST_LABEL[sop.checklistType]);
  }

  for (const worker of report.workers.slice(0, 15)) {
    add('Workers by compliance', worker.name, 'Outlet', worker.outlet);
    add('Workers by compliance', worker.name, 'Due', worker.stats.due, '', '', worker.outlet);
    add('Workers by compliance', worker.name, 'Rejected', worker.stats.rejected, '', '', worker.outlet);
    add('Workers by compliance', worker.name, 'Overdue', worker.stats.overdue, '', '', worker.outlet);
    add('Workers by compliance', worker.name, 'Compliance (%)', complianceValue(worker.stats.compliance), '', '', worker.outlet);
  }

  return rows;
}

export function buildComplianceReportCsv(report: ComplianceReport, role: ReportRole): string {
  return serializeCsv(REPORT_CSV_HEADERS, reportCsvRows(report, role));
}
