import { getActiveCompanyHeaderValue } from "@/lib/active-company-storage";
import type { Company } from "@/lib/services/company";

export type CompanyFilterValue = {
  companyEntityId: string;
  legacyCompanyId?: number;
  companyNameEn?: string;
};

/**
 * Default company for filters: the company selected in the header first, then the profile's default
 * company, then the first company the user can see.
 */
export function pickDefaultCompany(
  companies: Company[],
  options?: { defaultCompanyId?: string | null; activeCompanyId?: string | null },
): Company | undefined {
  if (companies.length === 0) return undefined;
  const { defaultCompanyId, activeCompanyId } = options ?? {};
  const headerCompanyId = activeCompanyId || getActiveCompanyHeaderValue(true);
  return (
    (headerCompanyId ? companies.find((c) => c.entityId === headerCompanyId) : undefined) ??
    (defaultCompanyId ? companies.find((c) => c.entityId === defaultCompanyId) : undefined) ??
    companies[0]
  );
}

/**
 * The company selected in the header, for pages that load their own company list.
 * Use it as the filter's starting value and as the value Reset goes back to.
 */
export function headerCompany(companies: Company[]): Company | undefined {
  return pickDefaultCompany(companies);
}

/** Legacy numeric id (as a string) of the header company, or `fallback` when there is none. */
export function headerCompanyLegacyId(companies: Company[], fallback = "all"): string {
  const company = headerCompany(companies);
  return company ? String(company.id) : fallback;
}

export function isCompanyFilterLocked(
  companies: Company[],
  isSuperAdmin: boolean,
): boolean {
  return !isSuperAdmin && companies.length === 1;
}

export function companyToFilterValue(company: Company | undefined): CompanyFilterValue | null {
  if (!company?.entityId) return null;
  return {
    companyEntityId: company.entityId,
    legacyCompanyId: company.id,
    companyNameEn: company.companyNameEn,
  };
}

export function entityIdFromFilterValue(
  value: string,
  companies: Company[],
): string {
  if (!value || value === "all") return "";
  const byEntity = companies.find((c) => c.entityId === value);
  if (byEntity) return byEntity.entityId;
  const asNum = parseInt(value, 10);
  if (!Number.isNaN(asNum)) {
    const byLegacy = companies.find((c) => c.id === asNum);
    if (byLegacy) return byLegacy.entityId;
  }
  return value;
}
