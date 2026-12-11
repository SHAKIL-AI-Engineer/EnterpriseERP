export type AccessMode = "Full" | "ReadOnly" | "NoData";

export const ACCESS_MODE_ROLES = [
  "Audit",
  "Compliance",
  "Non-Compliance",
  "Buyer",
  "Buyer Auditor",
] as const;

export function normalizeAccessMode(value: unknown): AccessMode {
  const text = typeof value === "string" ? value : "";
  if (text.toLowerCase() === "readonly") return "ReadOnly";
  if (text.toLowerCase() === "nodata") return "NoData";
  return "Full";
}

/** Effective mode stored on the signed-in user (populated from login/profile). */
export function getStoredAccessMode(): AccessMode {
  if (typeof window === "undefined") return "Full";
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return "Full";
    const parsed = JSON.parse(raw) as { accessMode?: unknown };
    return normalizeAccessMode(parsed.accessMode);
  } catch {
    return "Full";
  }
}

export function isReadOnlyMode(): boolean {
  return getStoredAccessMode() !== "Full";
}

export function accessModeLabel(mode: AccessMode): string {
  if (mode === "ReadOnly") return "Read-only";
  if (mode === "NoData") return "No data access";
  return "Full access";
}
