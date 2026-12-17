import api from "../api";
import { unwrapApiData } from "@/lib/api-response";
import { unwrapResponse } from "./api-helpers";

function stableIntFromGuid(guid: string): number {
  const hex = guid.replace(/-/g, "").slice(0, 8);
  const n = parseInt(hex, 16);
  return Number.isFinite(n) ? (n | 0) : 0;
}

/** List row + forms. `id` is a stable synthetic int for legacy UI; `entityId` is the API Guid. */
export interface Company {
  id: number;
  entityId: string;
  companyNameEn: string;
  companyNameBn: string;
  addressEn: string;
  addressBn: string;
  phoneNumber: string;
  registrationNo: string;
  industry: string;
  email: string;
  status: string;
  founded: number;
  logoPath?: string;
  authorizeSignaturePath?: string;
  website?: string;
  tradeLicenseNo?: string;
  bin?: string;
  tin?: string;
  createdAt?: string;
}

interface CompanySummaryApi {
  id: string;
  companyNameEn: string;
  industry?: string | null;
  logoUrl?: string | null;
  status: string;
  // Full company fields (the list returns them too, so the table and Details panel show real values).
  companyNameBn?: string | null;
  addressEn?: string | null;
  addressBn?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  tradeLicenseNo?: string | null;
  bin?: string | null;
  tin?: string | null;
  authorizeSignatureUrl?: string | null;
  foundedYear?: number | null;
  createdAt?: string;
}

interface PagedResultApi<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

interface CompanyDetailsApi {
  id: string;
  companyNameEn: string;
  companyNameBn?: string | null;
  addressEn?: string | null;
  addressBn?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  tradeLicenseNo?: string | null;
  bin?: string | null;
  tin?: string | null;
  logoUrl?: string | null;
  authorizeSignatureUrl?: string | null;
  industry?: string | null;
  foundedYear?: number | null;
  status: string;
  createdAt: string;
}

function mapSummaryToCompany(row: CompanySummaryApi): Company {
  return mapDetailsToCompany({ ...row, createdAt: row.createdAt ?? "" });
}

function mapDetailsToCompany(d: CompanyDetailsApi): Company {
  return {
    id: stableIntFromGuid(d.id),
    entityId: d.id,
    companyNameEn: d.companyNameEn,
    companyNameBn: d.companyNameBn ?? "",
    addressEn: d.addressEn ?? "",
    addressBn: d.addressBn ?? "",
    phoneNumber: d.phone ?? "",
    registrationNo: d.tradeLicenseNo ?? "",
    industry: d.industry ?? "",
    email: d.email ?? "",
    status: d.status,
    founded: d.foundedYear ?? new Date().getFullYear(),
    logoPath: d.logoUrl ?? undefined,
    authorizeSignaturePath: d.authorizeSignatureUrl ?? undefined,
    website: d.website ?? "",
    tradeLicenseNo: d.tradeLicenseNo ?? "",
    bin: d.bin ?? "",
    tin: d.tin ?? "",
    createdAt: d.createdAt,
  };
}

export interface AssignCompanyDto {
  userId: string;
  companyIds: string[];
}

export interface UserCompanyAccess {
  id: string;
  companyId: number;
  isDefaultCompany: boolean;
}

export const companyService = {
  getPage: async (params: { Page?: number; PageSize?: number } = {}): Promise<PagedResultApi<CompanySummaryApi>> => {
    const response = await api.get<unknown>("companies", {
      params: { Page: params.Page ?? 1, PageSize: params.PageSize ?? 50 },
    });
    return unwrapApiData<PagedResultApi<CompanySummaryApi>>(response.data);
  },

  getAll: async (): Promise<Company[]> => {
    const response = await api.get<unknown>("companies", {
      params: { Page: 1, PageSize: 50 },
    });
    const page = unwrapApiData<PagedResultApi<CompanySummaryApi>>(response.data);
    return (page.items ?? []).map(mapSummaryToCompany);
  },

  getMine: async (): Promise<Company[]> => {
    const response = await api.get<unknown>("companies/mine", {
      params: { Page: 1, PageSize: 50 },
    });
    const page = unwrapApiData<PagedResultApi<CompanySummaryApi>>(response.data);
    return (page.items ?? []).map(mapSummaryToCompany);
  },

  getById: async (id: string): Promise<Company> => {
    const response = await api.get<unknown>(`companies/${encodeURIComponent(id)}`);
    const dto = unwrapApiData<CompanyDetailsApi>(response.data);
    return mapDetailsToCompany(dto);
  },

  /** Create via multipart form (matches `CompaniesController` [FromForm]). */
  create: async (form: FormData): Promise<string> => {
    const response = await api.post<unknown>("companies", form);
    return unwrapApiData<string>(response.data);
  },

  /** Update via multipart form (matches `CompaniesController` [FromForm]). */
  update: async (id: string, form: FormData): Promise<void> => {
    await api.put(`companies/${encodeURIComponent(id)}`, form);
  },

  delete: async (id: string): Promise<void> => {
    await api.delete(`companies/${encodeURIComponent(id)}`);
  },

  setUserCompanies: async (userId: string, items: { companyId: string; isDefaultCompany: boolean }[]) => {
    const response = await api.post<unknown>(`users/${encodeURIComponent(userId)}/companies`, { items });
    return unwrapResponse<UserCompanyAccess[]>(response);
  },

  getMyCompanies: async () => {
    const response = await api.get<unknown>("auth/me/companies");
    return unwrapResponse<UserCompanyAccess[]>(response);
  },

  assignToUser: async (data: AssignCompanyDto) => {
    return companyService.setUserCompanies(
      data.userId,
      data.companyIds.map((companyId, index) => ({ companyId, isDefaultCompany: index === 0 })),
    );
  },

  getUserCompanies: async (userId: string) => {
    const response = await api.get<unknown>(`users/${encodeURIComponent(userId)}/companies`);
    const rows = unwrapResponse<UserCompanyAccess[]>(response);
    return rows.map((row) => ({
      id: row.companyId,
      companyId: row.companyId,
      isDefaultCompany: row.isDefaultCompany,
    }));
  },
};
