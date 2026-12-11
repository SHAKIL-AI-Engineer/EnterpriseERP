import api from "@/lib/api";
import { unwrapApiData } from "@/lib/api-response";
import { downloadBlob } from "@/lib/services/api-helpers";

// ---------------------------------------------------------------------------
// DTOs (mirror ComplianceService.Application / Infrastructure contracts)
// ---------------------------------------------------------------------------

export type RuleCategory = "Legal" | "Buyer";
export type Severity = "Critical" | "High" | "Medium" | "Low";
export type Confidence = "Confirmed" | "Indicative" | "InsufficientData";
export type VersionStatus = "Draft" | "Published" | "Retired";
export type VerificationStatus = "Unverified" | "Verified";

export interface EmployeeRef {
  employeeId: string;
  employeeCode: string;
  cardNo: number;
  name: string;
  department?: string | null;
  designation?: string | null;
  workLocation?: string | null;
  gender?: string | null;
  joinDate: string;
}

export interface ReportHeader {
  report: string;
  title: string;
  companyId: string;
  companyName: string;
  workLocations: string[];
  periodFrom: string;
  periodTo: string;
  generatedAt: string;
  generatedBy: string;
  ruleVersions: RuleVersionUsed[];
  dataStatement: string;
}

export interface RuleVersionUsed {
  ruleSetCode: string;
  ruleSetName: string;
  category: RuleCategory;
  versionId: string;
  versionNo: number;
  status: VersionStatus;
  effectiveFrom: string;
  effectiveTo?: string | null;
  contentHash?: string | null;
}

export interface ComplianceFinding {
  ruleSetCode: string;
  ruleSetName: string;
  category: RuleCategory;
  ruleSetVersionId: string;
  versionNo: number;
  versionStatus: VersionStatus;
  ruleCode: string;
  ruleName: string;
  severity: Severity;
  confidence: Confidence;
  citation?: string | null;
  ruleVerification: VerificationStatus;
  employeeId?: string | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  workLocation?: string | null;
  from?: string | null;
  to?: string | null;
  observed?: number | null;
  threshold?: number | null;
  unit?: string | null;
  message: string;
  evidence?: string | null;
}

export interface RuleCoverage {
  ruleSetCode: string;
  ruleCode: string;
  ruleName: string;
  evaluated: number;
  skipped: number;
  skippedReason?: string | null;
}

export interface TableReport<T> {
  header: ReportHeader;
  rows: T[];
  findings: ComplianceFinding[];
  coverage: RuleCoverage[];
}

export interface AttendanceSummaryRow {
  employee: EmployeeRef;
  daysWorked: number;
  absent: number;
  leave: number;
  restDays: number;
  restDaysWorked: number;
  incompleteDays: number;
  workedHours: number;
  overtimeHours: number;
  recordedOvertimeHours: number;
  manualExtraOtHours: number;
  maxDailyHours: number;
  maxWeeklyHours: number;
  corrections: number;
  findings: number;
}

export interface OvertimeWeekRow {
  employee: EmployeeRef;
  weekStart: string;
  weekEnd: string;
  daysWorked: number;
  incompleteDays: number;
  workedHours: number;
  regularHours: number;
  overtimeHours: number;
  recordedOvertimeHours: number;
  manualExtraOtHours: number;
}

export interface PayrollRow {
  employee: EmployeeRef;
  year: number;
  month: number;
  runStatus: string;
  basicSalary: number;
  grossSalary: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  overtimeHours: number;
  overtimeRate: number;
  overtimeAmount: number;
  totalEarnings: number;
  totalDeduction: number;
  netPayable: number;
  paidAmount: number;
  firstPaymentDate?: string | null;
  fullyPaidOn?: string | null;
  processedAt: string;
  correctionCount: number;
}

export interface LeaveRow {
  employee: EmployeeRef;
  leaveCode: string;
  leaveName: string;
  from: string;
  to: string;
  days: number;
  status: string;
}

export interface CorrectionRow {
  employee?: EmployeeRef | null;
  date: string;
  domain: string;
  changeType: string;
  source: string;
  changedFields: string;
  changedBy?: string | null;
  changedAt: string;
  beforeJson?: string | null;
  afterJson?: string | null;
  reason?: string | null;
}

export interface JobCardDay {
  date: string;
  day: string;
  status: string;
  isRestDay: boolean;
  inTime?: string | null;
  outTime?: string | null;
  breakMinutes: number;
  workedHours?: number | null;
  regularHours?: number | null;
  overtimeHours?: number | null;
  recordedOvertimeHours: number;
  manualExtraOtHours: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  isManualEntry: boolean;
  correctionCount: number;
  remarks?: string | null;
}

export interface JobCard {
  header: ReportHeader;
  employee: EmployeeRef;
  days: JobCardDay[];
  totals: {
    daysWorked: number;
    restDaysWorked: number;
    absent: number;
    leave: number;
    incompleteDays: number;
    workedHours: number;
    regularHours: number;
    overtimeHours: number;
    recordedOvertimeHours: number;
    manualExtraOtHours: number;
    corrections: number;
  };
  findings: ComplianceFinding[];
}

export interface CountBySeverity {
  severity: Severity;
  confirmed: number;
  indicative: number;
  insufficientData: number;
}

export interface CountByRule {
  ruleSetCode: string;
  category: RuleCategory;
  ruleCode: string;
  ruleName: string;
  severity: Severity;
  confirmed: number;
  indicative: number;
}

export interface CountByEmployee {
  employee: EmployeeRef;
  critical: number;
  high: number;
  medium: number;
  low: number;
}

export interface PreAuditDashboard {
  header: ReportHeader;
  hasPublishedRules: boolean;
  warnings: string[];
  employeesInScope: number;
  daysEvaluated: number;
  incompleteDays: number;
  bySeverity: CountBySeverity[];
  byRule: CountByRule[];
  topEmployees: CountByEmployee[];
  coverage: RuleCoverage[];
  findings: ComplianceFinding[];
}

export interface RuleVersionSummary {
  id: string;
  versionNo: number;
  status: VersionStatus;
  effectiveFrom: string;
  effectiveTo?: string | null;
  ruleCount: number;
  unverifiedCount: number;
  createdBy: string;
  createdAt: string;
  publishedBy?: string | null;
  publishedAt?: string | null;
  contentHash?: string | null;
  notes?: string | null;
}

export interface RuleSet {
  id: string;
  code: string;
  name: string;
  category: RuleCategory;
  description?: string | null;
  scopeNote?: string | null;
  sourceUrl?: string | null;
  versions: RuleVersionSummary[];
}

export interface RuleDefinition {
  id: string;
  code: string;
  name: string;
  kind: string;
  parametersJson: string;
  severity: Severity;
  citation?: string | null;
  sourceUrl?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isEnabled: boolean;
  verificationStatus: VerificationStatus;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  verificationNote?: string | null;
}

export interface RuleVersionDetail {
  set: RuleSet;
  version: RuleVersionSummary;
  rules: RuleDefinition[];
}

export interface RuleKind {
  kind: string;
  description: string;
  parameters: string[];
}

export interface CompanyStandard {
  code: string;
  name: string;
  category: RuleCategory;
  isEnabled: boolean;
  hasPublishedVersion: boolean;
}

export interface AuditorScope {
  id: string;
  userId: string;
  userName: string;
  companyId: string;
  workLocations: string[];
  ruleSetCodes: string[];
  validFrom: string;
  validTo: string;
  dataFrom?: string | null;
  reason?: string | null;
  grantedBy: string;
  grantedAt: string;
  revokedBy?: string | null;
  revokedAt?: string | null;
  revokeReason?: string | null;
  isActive: boolean;
}

export interface AuditorCandidate {
  userId: string;
  userName: string;
  fullName?: string | null;
  email?: string | null;
  isActive: boolean;
}

export interface GrantScopeInput {
  userId: string;
  userName: string;
  workLocations: string[];
  ruleSetCodes: string[];
  validFrom: string;
  validTo: string;
  dataFrom?: string | null;
  reason: string;
}

export interface AuditEvent {
  id: number;
  occurredAt: string;
  actorUserId?: string | null;
  actorName?: string | null;
  actorRoles?: string | null;
  action: string;
  resourceType?: string | null;
  resourceId?: string | null;
  companyId?: string | null;
  workLocation?: string | null;
  periodFrom?: string | null;
  periodTo?: string | null;
  outcome: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  traceId?: string | null;
  detailsJson?: string | null;
  previousHash: string;
  hash: string;
}

export interface AuditLogPage {
  items: AuditEvent[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface AuditChainCheck {
  isValid: boolean;
  eventsChecked: number;
  firstBrokenId?: number | null;
  problem?: string | null;
}

export type AuditorReport =
  | "attendance-summary"
  | "overtime"
  | "payroll"
  | "leave"
  | "findings"
  | "job-card"
  | "corrections";

export const auditActions = [
  "ReportView",
  "ReportExport",
  "AccessDenied",
  "ScopeGranted",
  "ScopeRevoked",
  "RuleVersionCreated",
  "RuleChanged",
  "RuleVerified",
  "RuleVersionPublished",
  "CompanyStandardsChanged",
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Params = Record<string, string | number | boolean | undefined | null>;

function clean(params: Params): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    out[key] = value;
  }
  return out;
}

const base = "compliance";

function get<T>(path: string, params?: Params) {
  return api.get(`${base}/${path}`, { params: params ? clean(params) : undefined }).then((r) => unwrapApiData<T>(r.data));
}

function post<T>(path: string, body?: unknown) {
  return api.post(`${base}/${path}`, body ?? {}).then((r) => unwrapApiData<T>(r.data));
}

function put<T>(path: string, body?: unknown) {
  return api.put(`${base}/${path}`, body ?? {}).then((r) => unwrapApiData<T>(r.data));
}

function del<T>(path: string) {
  return api.delete(`${base}/${path}`).then((r) => unwrapApiData<T>(r.data));
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export const complianceService = {
  // Auditor (read-only, scoped)
  myScopes: () => get<AuditorScope[]>("auditor/scopes/mine"),
  auditorLocations: () => get<string[]>("auditor/work-locations"),
  auditorEmployees: (params: { workLocation?: string; search?: string }) =>
    get<EmployeeRef[]>("auditor/employees", params),
  jobCard: (params: { employeeId: string; from?: string; to?: string; workLocation?: string; standard?: string }) =>
    get<JobCard>("auditor/job-card", params),
  attendanceSummary: (params: ReportParams) =>
    get<TableReport<AttendanceSummaryRow>>("auditor/attendance-summary", params),
  overtime: (params: ReportParams) => get<TableReport<OvertimeWeekRow>>("auditor/overtime", params),
  payroll: (params: ReportParams) => get<TableReport<PayrollRow>>("auditor/payroll", params),
  leave: (params: ReportParams) => get<TableReport<LeaveRow>>("auditor/leave", params),
  findings: (params: ReportParams) => get<TableReport<ComplianceFinding>>("auditor/findings", params),
  corrections: (params: ReportParams) =>
    get<TableReport<CorrectionRow>>("auditor/corrections", params),

  async exportReport(report: AuditorReport, format: "pdf" | "excel", params: ReportParams & { employeeId?: string }) {
    const response = await api.get(`${base}/auditor/export`, {
      params: clean({ ...params, report, format }),
      responseType: "blob",
    });
    const extension = format === "pdf" ? "pdf" : "xlsx";
    const mime =
      format === "pdf"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    downloadBlob(response.data, `${report}-${params.from ?? params.year ?? "report"}.${extension}`, mime);
  },

  // Internal pre-audit
  dashboard: (params: ReportParams) => get<PreAuditDashboard>("pre-audit/dashboard", params),
  workLocations: () => get<string[]>("pre-audit/work-locations"),

  // Rules
  ruleKinds: () => get<RuleKind[]>("rules/kinds"),
  ruleSets: () => get<RuleSet[]>("rules/sets"),
  ruleVersion: (id: string) => get<RuleVersionDetail>(`rules/versions/${id}`),
  createDraft: (code: string) => post<RuleVersionDetail>(`rules/sets/${encodeURIComponent(code)}/versions`),
  updateDraft: (id: string, body: { effectiveFrom: string; notes?: string | null }) =>
    put<RuleVersionDetail>(`rules/versions/${id}`, body),
  addRule: (versionId: string, body: RuleInput) =>
    post<RuleDefinition>(`rules/versions/${versionId}/rules`, body),
  updateRule: (versionId: string, ruleId: string, body: RuleInput) =>
    put<RuleDefinition>(`rules/versions/${versionId}/rules/${ruleId}`, body),
  deleteRule: (versionId: string, ruleId: string) =>
    del<boolean>(`rules/versions/${versionId}/rules/${ruleId}`),
  verifyRule: (versionId: string, ruleId: string, note: string) =>
    post<RuleDefinition>(`rules/versions/${versionId}/rules/${ruleId}/verify`, { note }),
  publish: (versionId: string) => post<RuleVersionDetail>(`rules/versions/${versionId}/publish`),
  companyStandards: () => get<CompanyStandard[]>("rules/company-standards"),
  setCompanyStandards: (enabledCodes: string[]) =>
    put<CompanyStandard[]>("rules/company-standards", { enabledCodes }),

  // Auditor scopes
  candidates: () => get<AuditorCandidate[]>("auditors/candidates"),
  scopes: (userId?: string) => get<AuditorScope[]>("auditors/scopes", { userId }),
  grantScope: (body: GrantScopeInput) => post<AuditorScope>("auditors/scopes", body),
  revokeScope: (id: string, reason: string) => post<AuditorScope>(`auditors/scopes/${id}/revoke`, { reason }),

  // Immutable audit log
  auditLog: (params: {
    action?: string;
    actor?: string;
    from?: string;
    to?: string;
    allCompanies?: boolean;
    page?: number;
    pageSize?: number;
  }) => get<AuditLogPage>("audit-log", params),
  verifyAuditLog: () => get<AuditChainCheck>("audit-log/verify"),
};

export interface ReportParams {
  [key: string]: string | number | boolean | undefined | null;
  from?: string;
  to?: string;
  year?: number;
  month?: number;
  workLocation?: string;
  standard?: string;
  employeeId?: string;
}

export interface RuleInput {
  code: string;
  name: string;
  kind: string;
  parametersJson: string;
  severity: Severity;
  citation?: string | null;
  sourceUrl?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isEnabled: boolean;
  verificationNote?: string | null;
}
