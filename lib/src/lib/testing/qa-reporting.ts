import type { NavigatorOwnedTestRecord, NavigatorTestStatus } from '../core/contracts';
import type { NavigatorAutomatedTestReport, NavigatorTestEvidence } from './automated-testing';
import { safeText } from '../core/policy';

export type NavigatorQaReportScope = 'full' | 'failed' | 'summary';
export type NavigatorQaReportFormat = 'markdown' | 'text';

export interface NavigatorQaFailure {
  caseId: string;
  workflowId?: string;
  controlId?: string;
  expected: string;
  actual: string;
  error: string;
  reproductionInstructions: readonly string[];
  establishedRootCause?: string;
  recommendedFix?: string;
}

export interface NavigatorQaReport {
  reportReference: string;
  testName: string;
  runId: string;
  hostName: string;
  hostVersion?: string;
  moduleIds: readonly string[];
  executionDate: string;
  libraryVersion: string;
  status: NavigatorTestStatus;
  totalTestCases: number;
  summary: Readonly<Record<NavigatorTestStatus, number>>;
  coverage: { verified: number; total: number; percentage: number };
  expectedVersusActual: readonly NavigatorTestEvidence[];
  failedControlIds: readonly string[];
  failures: readonly NavigatorQaFailure[];
  cleanupStatus: NavigatorTestStatus;
  ownedRecords: readonly NavigatorOwnedTestRecord[];
}

export interface NavigatorQaHistorySnapshot {
  schemaVersion: 1;
  reports: readonly NavigatorQaReport[];
  ownedRecords: readonly NavigatorOwnedTestRecord[];
}

export interface NavigatorQaPersistence {
  read(signal: AbortSignal): Promise<unknown>;
  write(snapshot: unknown, signal: AbortSignal): Promise<void>;
}

export function createNavigatorQaReport(
  source: NavigatorAutomatedTestReport,
  context: { hostName: string; hostVersion?: string; libraryVersion: string; executionDate?: string },
): NavigatorQaReport {
  const failed = source.results.filter(({ status }) => status === 'FAIL' || status === 'BLOCKED');
  const failures = failed.map((result): NavigatorQaFailure => {
    const evidence = result.evidence.find(({ status }) => status === 'FAIL' || status === 'BLOCKED') || result.evidence[0];
    const actual = reportText(evidence?.actual || result.message, 500) || 'No verified result was returned.';
    const diagnosis = diagnose(actual);
    return {
      caseId: reportId(result.caseId) || 'unknown-case', workflowId: reportId(evidence?.workflowId),
      controlId: reportId(evidence?.controlId),
      expected: reportText(evidence?.expected, 500) || 'Registered expected result.', actual,
      error: actual,
      reproductionInstructions: source.plan.navigationSteps.slice(0, 30).map((step, index) =>
        `${index + 1}. ${reportText(step, 300) || 'Perform the registered workflow step.'}`),
      ...diagnosis,
    };
  });
  const evidence = source.evidence.slice(0, 500).map((item) => ({ ...item,
    caseId: reportId(item.caseId) || 'unknown-case', featureId: reportId(item.featureId) || 'unknown-feature',
    workflowId: reportId(item.workflowId), stepId: reportId(item.stepId), controlId: reportId(item.controlId),
    completionSignal: reportId(item.completionSignal), expected: reportText(item.expected, 500) || 'Registered result.',
    actual: reportText(item.actual, 500) || 'No verified result was returned.', evidenceId: reportId(item.evidenceId) }));
  const total = source.results.filter(({ caseId }) => !caseId.endsWith('-cleanup')).length;
  const verified = source.results.filter(({ caseId, status }) => !caseId.endsWith('-cleanup') &&
    (status === 'PASS' || status === 'FAIL')).length;
  return {
    reportReference: `${reportId(source.runId) || 'navigator'}-report`,
    testName: reportText(source.plan.objective, 300) || 'Auto Navigator test run',
    runId: reportId(source.runId) || 'unknown-run', hostName: reportText(context.hostName, 120) || 'Authorized host',
    hostVersion: reportText(context.hostVersion, 80), moduleIds: source.plan.targetModuleIds.flatMap((id) => reportId(id) || []),
    executionDate: validDate(context.executionDate) || new Date().toISOString(),
    libraryVersion: reportText(context.libraryVersion, 40) || 'unknown', status: source.status,
    totalTestCases: total, summary: { ...source.summary },
    coverage: { verified, total, percentage: total ? Math.round(verified / total * 10000) / 100 : 0 },
    expectedVersusActual: evidence, failedControlIds: [...new Set(failures.flatMap(({ controlId }) => controlId || []))],
    failures, cleanupStatus: source.cleanupStatus, ownedRecords: source.ownedRecords.map(copyOwnedRecord),
  };
}

export function formatNavigatorQaReport(
  report: NavigatorQaReport,
  format: NavigatorQaReportFormat = 'markdown',
  scope: NavigatorQaReportScope = 'full',
): string {
  const heading = (title: string) => format === 'markdown' ? `## ${title}` : title.toUpperCase();
  const bullet = (value: string) => `- ${value}`;
  const lines = [format === 'markdown' ? `# ${report.testName}` : report.testName.toUpperCase(), '',
    `Run ID: ${report.runId}`, `Report: ${report.reportReference}`, `Host: ${report.hostName}${report.hostVersion ? ` (${report.hostVersion})` : ''}`,
    `Modules: ${report.moduleIds.join(', ') || 'Not registered'}`, `Executed: ${report.executionDate}`,
    `Library version: ${report.libraryVersion}`, `Status: ${report.status}`, ''];
  lines.push(heading('Test Summary'),
    bullet(`Total: ${report.totalTestCases}`), bullet(`Passed: ${report.summary.PASS}`),
    bullet(`Failed: ${report.summary.FAIL}`), bullet(`Skipped: ${report.summary.SKIPPED}`),
    bullet(`Blocked: ${report.summary.BLOCKED}`), bullet(`Not verified: ${report.summary['NOT VERIFIED']}`),
    bullet(`Coverage: ${report.coverage.percentage}% (${report.coverage.verified}/${report.coverage.total})`),
    bullet(`Cleanup: ${report.cleanupStatus}`), '');
  if (scope === 'summary') return lines.join('\n').trim();
  lines.push(heading('Failed and Blocked Cases'));
  if (!report.failures.length) lines.push('No failed or blocked cases.');
  for (const failure of report.failures) {
    lines.push('', format === 'markdown' ? `### ${failure.caseId}` : failure.caseId,
      bullet(`Control: ${failure.controlId || 'Not registered'}`), bullet(`Expected: ${failure.expected}`),
      bullet(`Actual: ${failure.actual}`), bullet(`Error: ${failure.error}`));
    if (failure.establishedRootCause) lines.push(bullet(`Established root cause: ${failure.establishedRootCause}`));
    if (failure.recommendedFix) lines.push(bullet(`Recommended fix: ${failure.recommendedFix}`));
    lines.push('Reproduction:', ...failure.reproductionInstructions);
  }
  if (scope === 'failed') return lines.join('\n').trim();
  lines.push('', heading('Detailed Results'));
  for (const item of report.expectedVersusActual) lines.push(
    bullet(`${item.caseId}${item.controlId ? ` / ${item.controlId}` : ''}: ${item.status}`),
    `  Expected: ${item.expected}`, `  Actual: ${item.actual}`);
  lines.push('', heading('Synthetic Data Lifecycle'));
  if (!report.ownedRecords.length) lines.push('No Navigator-owned records were registered.');
  for (const record of report.ownedRecords) lines.push(bullet(
    `${record.recordId}: ${record.lifecycleStatus}; verification ${record.verificationStatus}; cleanup ${record.cleanupStatus}`));
  return lines.join('\n').trim();
}

/** Memory-first history with an optional host-authorized persistence boundary. */
export class NavigatorQaHistory {
  private value: NavigatorQaHistorySnapshot = { schemaVersion: 1, reports: [], ownedRecords: [] };
  constructor(private readonly persistence?: NavigatorQaPersistence) {}

  snapshot(): NavigatorQaHistorySnapshot {
    return structuredClone(this.value);
  }

  async load(signal: AbortSignal): Promise<NavigatorQaHistorySnapshot> {
    if (!this.persistence) return this.snapshot();
    const value = await this.persistence.read(signal);
    signal.throwIfAborted();
    this.value = parseSnapshot(value);
    return this.snapshot();
  }

  async append(report: NavigatorQaReport, signal: AbortSignal): Promise<NavigatorQaHistorySnapshot> {
    const records = new Map(this.value.ownedRecords.map((record) => [`${record.testRunId}:${record.recordId}`, record]));
    for (const record of report.ownedRecords) records.set(`${record.testRunId}:${record.recordId}`, copyOwnedRecord(record));
    this.value = { schemaVersion: 1, reports: [...this.value.reports, report].slice(-100),
      ownedRecords: [...records.values()].slice(-1000) };
    if (this.persistence) await this.persistence.write(this.snapshot(), signal);
    return this.snapshot();
  }
}

function diagnose(message: string): Pick<NavigatorQaFailure, 'establishedRootCause' | 'recommendedFix'> {
  if (/permission|authoriz|authentication/i.test(message)) return { establishedRootCause: 'The authorized host rejected access.',
    recommendedFix: 'Grant the required synthetic-test permission or correct the registered authorization policy.' };
  if (/disabled|hidden|unavailable|control/i.test(message)) return { establishedRootCause: 'The registered control was unavailable in the observed host state.',
    recommendedFix: 'Correct the registered control state, prerequisite, or approved alternate path.' };
  if (/completion|revision|state|expected/i.test(message)) return { establishedRootCause: 'The registered completion signal or expected state was not observed.',
    recommendedFix: 'Correct the workflow transition or its registered completion-state contract.' };
  if (/cleanup|record/i.test(message)) return { establishedRootCause: 'Cleanup could not verify every exact Navigator-owned record ID.',
    recommendedFix: 'Repair the authorized cleanup integration and retain the ownership ledger until verification succeeds.' };
  return {};
}

function reportText(value: unknown, maximum: number): string | undefined {
  if (typeof value !== 'string') return;
  const redacted = value
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[redacted]')
    .replace(/\b(?:\+?\d[\d ()-]{7,}\d)\b/g, '[redacted]')
    .replace(/\b(?:password|token|secret|credential|clinical note|patient name)\s*[:=]\s*\S+/gi, '$1: [redacted]');
  const text = safeText(redacted, maximum);
  if (!text) return;
  return text;
}

function reportId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/.test(value) ? value : undefined;
}

function validDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 40 || !Number.isFinite(Date.parse(value))) return;
  return new Date(value).toISOString();
}

function copyOwnedRecord(record: NavigatorOwnedTestRecord): NavigatorOwnedTestRecord {
  return { recordId: reportId(record.recordId) || 'invalid-record', sessionId: reportId(record.sessionId) || 'invalid-session',
    testRunId: reportId(record.testRunId) || 'invalid-run', featureId: reportId(record.featureId) || 'invalid-feature',
    creationTimestamp: validDate(record.creationTimestamp) || new Date(0).toISOString(),
    verificationStatus: record.verificationStatus, lifecycleStatus: record.lifecycleStatus,
    cleanupStatus: record.cleanupStatus };
}

function parseSnapshot(value: unknown): NavigatorQaHistorySnapshot {
  if (!value || typeof value !== 'object' || (value as { schemaVersion?: unknown }).schemaVersion !== 1) return {
    schemaVersion: 1, reports: [], ownedRecords: [] };
  const source = value as { reports?: unknown; ownedRecords?: unknown };
  const reports = Array.isArray(source.reports) ? source.reports.filter(isReport).slice(-100).map(sanitizeStoredReport) : [];
  const records = Array.isArray(source.ownedRecords) ? source.ownedRecords.filter(isOwnedRecord).slice(-1000).map(copyOwnedRecord) : [];
  return { schemaVersion: 1, reports: structuredClone(reports), ownedRecords: records };
}

function sanitizeStoredReport(report: NavigatorQaReport): NavigatorQaReport {
  const failures = report.failures.slice(0, 500).flatMap((failure) => {
    const caseId = reportId(failure.caseId);
    if (!caseId) return [];
    return [{ caseId, workflowId: reportId(failure.workflowId), controlId: reportId(failure.controlId),
      expected: reportText(failure.expected, 500) || 'Registered expected result.',
      actual: reportText(failure.actual, 500) || 'No verified result was returned.',
      error: reportText(failure.error, 500) || 'No safe error detail was returned.',
      reproductionInstructions: Array.isArray(failure.reproductionInstructions)
        ? failure.reproductionInstructions.slice(0, 30).flatMap((item) => reportText(item, 300) || []) : [],
      establishedRootCause: reportText(failure.establishedRootCause, 300),
      recommendedFix: reportText(failure.recommendedFix, 300) }];
  });
  const evidence = report.expectedVersusActual.slice(0, 500).flatMap((item) => {
    const caseId = reportId(item.caseId);
    const featureId = reportId(item.featureId);
    const status = testStatus(item.status);
    if (!caseId || !featureId || !status) return [];
    return [{ ...item, caseId, featureId, status, workflowId: reportId(item.workflowId),
      stepId: reportId(item.stepId), controlId: reportId(item.controlId),
      completionSignal: reportId(item.completionSignal), evidenceId: reportId(item.evidenceId),
      expected: reportText(item.expected, 500) || 'Registered result.',
      actual: reportText(item.actual, 500) || 'No verified result was returned.' }];
  });
  const total = safeCount(report.totalTestCases);
  const verified = Math.min(total, safeCount(report.coverage?.verified));
  const records = report.ownedRecords.filter(isOwnedRecord).slice(0, 1000).map(copyOwnedRecord);
  const status = testStatus(report.status) || 'NOT VERIFIED';
  const cleanupStatus = testStatus(report.cleanupStatus) || 'NOT VERIFIED';
  return { reportReference: reportId(report.reportReference)!, testName: reportText(report.testName, 300) || 'Auto Navigator test run',
    runId: reportId(report.runId)!, hostName: reportText(report.hostName, 120) || 'Authorized host',
    hostVersion: reportText(report.hostVersion, 80), moduleIds: report.moduleIds.slice(0, 100).flatMap((id) => reportId(id) || []),
    executionDate: validDate(report.executionDate) || new Date(0).toISOString(),
    libraryVersion: reportText(report.libraryVersion, 40) || 'unknown', status, totalTestCases: total,
    summary: { PASS: safeCount(report.summary?.PASS), FAIL: safeCount(report.summary?.FAIL),
      SKIPPED: safeCount(report.summary?.SKIPPED), BLOCKED: safeCount(report.summary?.BLOCKED),
      'NOT VERIFIED': safeCount(report.summary?.['NOT VERIFIED']) },
    coverage: { verified, total, percentage: total ? Math.round(verified / total * 10000) / 100 : 0 },
    expectedVersusActual: evidence, failedControlIds: report.failedControlIds.slice(0, 500).flatMap((id) => reportId(id) || []),
    failures, cleanupStatus, ownedRecords: records };
}

function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? Math.min(value, 1_000_000) : 0;
}

function testStatus(value: unknown): NavigatorTestStatus | undefined {
  return value === 'PASS' || value === 'FAIL' || value === 'SKIPPED' || value === 'BLOCKED' || value === 'NOT VERIFIED'
    ? value : undefined;
}

function isReport(value: unknown): value is NavigatorQaReport {
  if (!value || typeof value !== 'object') return false;
  const report = value as Partial<NavigatorQaReport>;
  return !!reportId(report.reportReference) && !!reportId(report.runId) && Array.isArray(report.failures) &&
    Array.isArray(report.expectedVersusActual) && Array.isArray(report.ownedRecords) &&
    Array.isArray(report.moduleIds) && Array.isArray(report.failedControlIds) &&
    !!report.summary && typeof report.summary === 'object' && !!report.coverage && typeof report.coverage === 'object';
}

function isOwnedRecord(value: unknown): value is NavigatorOwnedTestRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<NavigatorOwnedTestRecord>;
  return !!reportId(record.recordId) && !!reportId(record.sessionId) && !!reportId(record.testRunId) &&
    !!reportId(record.featureId) && !!validDate(record.creationTimestamp);
}
