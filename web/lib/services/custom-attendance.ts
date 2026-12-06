import api from "../api";
import { platformApiUrl, unwrapResponse } from "./api-helpers";

export type CustomAttendanceCategory = "OutsideDuty" | "Training" | "Tour" | "FactoryEvent" | "Other";
export type CustomAttendanceMode = "Time" | "Status";
export type CustomAttendanceStatus = "ManualPresent" | "Present" | "Leave" | "LeaveWithoutPay" | "Absent";
export type CustomAttendanceAction = "Create" | "Update" | "Skip";

export interface CustomAttendanceRequest {
  companyId: string;
  fromDate: string;
  toDate: string;
  category: CustomAttendanceCategory;
  mode: CustomAttendanceMode;
  inTime?: string | null;
  outTime?: string | null;
  status?: CustomAttendanceStatus | null;
  reason: string;
  skipWeeklyOff: boolean;
  skipHolidays: boolean;
  overwriteExisting: boolean;
  departmentId?: string;
  sectionId?: string;
  designationId?: string;
  groupId?: string;
  lineName?: string;
  employeeIDs?: string[];
}

export interface CustomAttendancePreviewRow {
  employeeGuid: string;
  employeeID: string;
  employeeName: string;
  departmentName?: string | null;
  sectionName?: string | null;
  designationName?: string | null;
  attendanceDate: string;
  dayType: string;
  shiftName?: string | null;
  action: CustomAttendanceAction;
  skipReason?: string | null;
  currentStatus?: string | null;
  currentInTime?: string | null;
  currentOutTime?: string | null;
  newInTime?: string | null;
  newOutTime?: string | null;
  newStatus?: string | null;
}

export interface CustomAttendanceSkipCount {
  reason: string;
  count: number;
}

export interface CustomAttendancePreview {
  employeeCount: number;
  dayCount: number;
  totalCells: number;
  createCount: number;
  updateCount: number;
  skipCount: number;
  skipBreakdown: CustomAttendanceSkipCount[];
  rows: CustomAttendancePreviewRow[];
  rowsTruncated: boolean;
}

export interface CustomAttendanceApplyResult {
  batchId: string;
  employeeCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  skipBreakdown: CustomAttendanceSkipCount[];
}

export interface CustomAttendanceBatch {
  id: string;
  fromDate: string;
  toDate: string;
  category: CustomAttendanceCategory;
  mode: CustomAttendanceMode;
  inTime?: string | null;
  outTime?: string | null;
  status?: string | null;
  reason: string;
  skipWeeklyOff: boolean;
  skipHolidays: boolean;
  overwriteExisting: boolean;
  employeeCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  isReverted: boolean;
  revertedAt?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface CustomAttendanceBatchItem {
  id: string;
  employeeGuid: string;
  employeeID: string;
  attendanceDate: string;
  dailyAttendanceId: string;
  wasCreated: boolean;
  previousStatus?: string | null;
  resultStatus: string;
}

export interface CustomAttendanceBatchDetail {
  batch: CustomAttendanceBatch;
  items: CustomAttendanceBatchItem[];
}

export interface CustomAttendanceBatchPage {
  items: CustomAttendanceBatch[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface CustomAttendanceRevertResult {
  batchId: string;
  revertedCount: number;
  skippedCount: number;
  messages: string[];
}

const base = "/api/v1/attendance/custom";

export const customAttendanceApi = {
  preview: async (request: CustomAttendanceRequest) => {
    const response = await api.post<unknown>(platformApiUrl(`${base}/preview`), request);
    return unwrapResponse<CustomAttendancePreview>(response);
  },

  apply: async (request: CustomAttendanceRequest) => {
    const response = await api.post<unknown>(platformApiUrl(`${base}/apply`), request);
    return unwrapResponse<CustomAttendanceApplyResult>(response);
  },

  getBatches: async (companyId: string, page = 1, pageSize = 10) => {
    const response = await api.get<unknown>(platformApiUrl(`${base}/batches`), {
      params: { companyId, page, pageSize },
    });
    return unwrapResponse<CustomAttendanceBatchPage>(response);
  },

  getBatch: async (companyId: string, id: string) => {
    const response = await api.get<unknown>(
      platformApiUrl(`${base}/batches/${encodeURIComponent(id)}`),
      { params: { companyId } },
    );
    return unwrapResponse<CustomAttendanceBatchDetail>(response);
  },

  revertBatch: async (companyId: string, id: string) => {
    const response = await api.post<unknown>(
      platformApiUrl(`${base}/batches/${encodeURIComponent(id)}/revert`),
      null,
      { params: { companyId } },
    );
    return unwrapResponse<CustomAttendanceRevertResult>(response);
  },
};
