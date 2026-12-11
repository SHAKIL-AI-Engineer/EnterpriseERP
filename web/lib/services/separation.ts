import api from "../api";
import { unwrapApiData } from "@/lib/api-response";
import { toLegacyPagedResult, unwrapPaginatedApiData } from "@/lib/pagination/unwrap";
import type { LegacyPagedResult } from "@/lib/pagination/types";

/** Row returned by GET /api/v1/hr/separation. */
export interface Separation {
  id: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  punchNumber: number;
  departmentName?: string | null;
  designationName?: string | null;
  lastWorkingDate: string;
  type: string;
  reason: string;
  status: string;
  adminRemark?: string | null;
  isSettled: boolean;
  createdAt: string;
  updatedAt?: string | null;
}

export interface CreateSeparationDto {
  employeeId: string;
  lastWorkingDate: string;
  /** Resign | Terminated | Retirement | Dismissal | Death */
  type: string;
  reason: string;
  companyId?: string;
}

export interface SeparationQuery {
  page?: number;
  pageSize?: number;
  companyId?: string;
  employeeId?: string;
  status?: string;
  type?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
}

export type SeparationPage = LegacyPagedResult<Separation>;

export const separationService = {
  /** GET /api/v1/hr/separation */
  getSeparations: async (params?: SeparationQuery): Promise<SeparationPage> => {
    const response = await api.get<unknown>("hr/separation", {
      params: {
        page: params?.page,
        pageSize: params?.pageSize,
        companyId: params?.companyId,
        employeeId: params?.employeeId,
        status: params?.status,
        type: params?.type,
        fromDate: params?.fromDate,
        toDate: params?.toDate,
        search: params?.search,
      },
    });
    return toLegacyPagedResult(unwrapPaginatedApiData<Separation>(response.data));
  },

  /** GET /api/v1/hr/separation/{id} */
  getSeparation: async (id: string): Promise<Separation> => {
    const response = await api.get<unknown>(`hr/separation/${encodeURIComponent(id)}`);
    return unwrapApiData<Separation>(response.data);
  },

  /** POST /api/v1/hr/separation */
  createSeparation: async (data: CreateSeparationDto): Promise<string> => {
    const response = await api.post<unknown>("hr/separation", data);
    return unwrapApiData<string>(response.data);
  },

  /** PUT /api/v1/hr/separation/{id}/status */
  updateStatus: async (
    id: string,
    status: string,
    adminRemark?: string,
    isSettled?: boolean,
  ): Promise<string> => {
    const response = await api.put<unknown>(`hr/separation/${encodeURIComponent(id)}/status`, {
      status,
      adminRemark,
      isSettled,
    });
    return unwrapApiData<string>(response.data);
  },

  /** DELETE /api/v1/hr/separation/{id} */
  deleteSeparation: async (id: string): Promise<void> => {
    await api.delete(`hr/separation/${encodeURIComponent(id)}`);
  },
};
