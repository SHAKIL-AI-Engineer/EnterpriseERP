"use client";

import * as React from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope";
import { entityIdFromFilterValue } from "@/lib/company-filter-scope";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (entityId: string, legacyId?: number) => void;
  disabled?: boolean;
  showAllOption?: boolean;
  allOptionLabel?: string;
  className?: string;
  isLoading?: boolean;
  placeholder?: string;
};

export function ScopedCompanySelect({
  value,
  onChange,
  disabled = false,
  showAllOption = false,
  allOptionLabel = "All Companies",
  className,
  isLoading = false,
  placeholder = "Select company",
}: Props) {
  const { companies, loading, isCompanyLocked, lockedCompany, defaultCompany } =
    useCompanyFilterScope();

  const effectiveValue = React.useMemo(() => {
    if (isCompanyLocked && lockedCompany) return lockedCompany.entityId;
    if (value) return entityIdFromFilterValue(value, companies) || value;
    // With an "All" option, an empty value means All: never show a company the parent has not selected.
    if (showAllOption) return "";
    return defaultCompany?.entityId ?? "";
  }, [isCompanyLocked, lockedCompany, value, companies, defaultCompany, showAllOption]);

  const didInitRef = React.useRef(false);
  /** Header company last applied to the parent; when the header changes, the filter follows it. */
  const appliedDefaultRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (loading || isLoading || didInitRef.current) return;
    if (isCompanyLocked && lockedCompany && effectiveValue !== value) {
      didInitRef.current = true;
      onChange(lockedCompany.entityId, lockedCompany.id);
      return;
    }
    // First load: select the default company in the parent too, so what is shown is what is filtered.
    if (!value && defaultCompany) {
      didInitRef.current = true;
      appliedDefaultRef.current = defaultCompany.entityId;
      onChange(defaultCompany.entityId, defaultCompany.id);
    }
  }, [
    loading,
    isLoading,
    isCompanyLocked,
    lockedCompany,
    effectiveValue,
    value,
    defaultCompany,
    showAllOption,
    onChange,
  ]);

  // Header company changed after the first load: select it here too.
  React.useEffect(() => {
    if (loading || isLoading || isCompanyLocked || !defaultCompany) return;
    if (appliedDefaultRef.current === null) {
      appliedDefaultRef.current = defaultCompany.entityId;
      return;
    }
    if (appliedDefaultRef.current === defaultCompany.entityId) return;
    appliedDefaultRef.current = defaultCompany.entityId;
    didInitRef.current = true;
    onChange(defaultCompany.entityId, defaultCompany.id);
  }, [loading, isLoading, isCompanyLocked, defaultCompany, onChange]);

  const selectDisabled = disabled || isLoading || loading || isCompanyLocked;

  return (
    <NativeSelect
      value={effectiveValue || (showAllOption ? "all" : "")}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "all") {
          onChange("", undefined);
          return;
        }
        const company = companies.find((c) => c.entityId === raw);
        onChange(raw, company?.id);
      }}
      className={cn("h-9", className)}
      disabled={selectDisabled}
    >
      {showAllOption ? <option value="all">{allOptionLabel}</option> : null}
      {!showAllOption && !effectiveValue ? (
        <option value="" disabled>
          {placeholder}
        </option>
      ) : null}
      {companies.map((c) => (
        <option key={c.entityId} value={c.entityId}>
          {c.companyNameEn}
        </option>
      ))}
    </NativeSelect>
  );
}
