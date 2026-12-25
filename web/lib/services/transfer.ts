import api from "@/lib/api";
import { unwrapApiData } from "@/lib/api-response";
import type { LegacyPagedResult } from "@/lib/pagination/types";
import { toLegacyPagedResult, unwrapPaginatedApiData } from "@/lib/pagination/unwrap";
import type { HrTransferItem } from "@/lib/services/hr-types";

const BASE = "hr/Employees/transfers";

export type TransferChange = "department" | "section" | "designation" | "grade" | "line" | "supervisor";

export interface TransferFilters {
  /** Company entity id. */
  companyId?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
  /** Which side the placement filters match; empty matches either. */
  direction?: "" | "from" | "to";
  /** Entity ids. */
  departmentId?: string;
  sectionId?: string;
  designationId?: string;
  change?: "" | TransferChange;
}

export interface TransferSummary {
  transfers: number;
  employees: number;
  thisMonth: number;
  departmentChanges: number;
  designationChanges: number;
}

export interface Placement {
  departmentId?: string | null;
  departmentName?: string | null;
  sectionId?: string | null;
  sectionName?: string | null;
  designationId?: string | null;
  designationName?: string | null;
  gradeId?: string | null;
  gradeName?: string | null;
  workLocation?: string | null;
  supervisorId?: string | null;
  supervisorName?: string | null;
}

/** What a move does (or would do) for one employee. */
export interface TransferPlan {
  employeeCode: string;
  employeeEntityId?: string | null;
  fullName: string;
  currentSince?: string | null;
  from?: Placement | null;
  to?: Placement | null;
  note?: string | null;
  error?: string | null;
}

/** Fields left out keep their current value. */
export interface TransferRequest {
  companyId: string;
  employeeCodes: string[];
  effectiveDate: string;
  reason?: string;
  /** The department follows from the section. */
  sectionId?: string;
  designationId?: string;
  gradeId?: string;
  /** Line name; an empty string clears the line. */
  workLocation?: string;
  supervisorCode?: string;
}

export interface PlacementChange {
  label: string;
  from?: string | null;
  to?: string | null;
}

/** Only the fields that differ, in a fixed order. */
export function placementChanges(from?: Placement | null, to?: Placement | null): PlacementChange[] {
  const rows: PlacementChange[] = [
    { label: "Department", from: from?.departmentName, to: to?.departmentName },
    { label: "Section", from: from?.sectionName, to: to?.sectionName },
    { label: "Designation", from: from?.designationName, to: to?.designationName },
    { label: "Grade", from: from?.gradeName, to: to?.gradeName },
    { label: "Line", from: from?.workLocation, to: to?.workLocation },
    { label: "Supervisor", from: from?.supervisorName, to: to?.supervisorName },
  ];
  return rows.filter((r) => (r.from ?? "").trim().toLowerCase() !== (r.to ?? "").trim().toLowerCase());
}

export function transferChanges(t: HrTransferItem): PlacementChange[] {
  return placementChanges(
    { departmentName: t.fromDepartmentName, sectionName: t.fromSectionName, designationName: t.fromDesignationName, gradeName: t.fromGradeName, workLocation: t.fromWorkLocation, supervisorName: t.fromSupervisorName },
    { departmentName: t.toDepartmentName, sectionName: t.toSectionName, designationName: t.toDesignationName, gradeName: t.toGradeName, workLocation: t.toWorkLocation, supervisorName: t.toSupervisorName },
  );
}

const filterParams = (f: TransferFilters) =>
  Object.fromEntries(Object.entries({ ...f, search: f.search?.trim() }).filter(([, v]) => v !== undefined && v !== ""));

export const transferService = {
  list: async (filters: TransferFilters, paging: Record<string, unknown>): Promise<LegacyPagedResult<HrTransferItem>> => {
    const response = await api.get<unknown>(BASE, { params: { ...paging, ...filterParams(filters) } });
    return toLegacyPagedResult(unwrapPaginatedApiData<HrTransferItem>(response.data));
  },
  summary: async (filters: TransferFilters): Promise<TransferSummary> =>
    unwrapApiData<TransferSummary>((await api.get<unknown>(`${BASE}/summary`, { params: filterParams(filters) })).data),
  /** Shows the result for each employee without saving. */
  preview: async (request: TransferRequest, signal?: AbortSignal): Promise<TransferPlan[]> =>
    unwrapApiData<TransferPlan[]>((await api.post<unknown>(`${BASE}/preview`, request, { signal })).data),
  /** Saves every employee's move, or none. */
  transfer: async (request: TransferRequest): Promise<TransferPlan[]> =>
    unwrapApiData<TransferPlan[]>((await api.post<unknown>(BASE, request)).data),
};
