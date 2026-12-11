"use client"

import { IconLock } from "@tabler/icons-react"
import { useAuth } from "@/components/providers/auth-provider"

/**
 * Persistent notice for auditor/compliance/buyer roles: the Management module is
 * visible with real data, but the account cannot change any ERP data.
 */
export function ReadOnlyBanner() {
  const { isReadOnly, accessMode } = useAuth()
  if (!isReadOnly) return null

  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/40 bg-amber-500/15 px-4 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
    >
      <IconLock className="size-3.5" aria-hidden />
      <span>
        {accessMode === "NoData" ? "No data access" : "Read-only access"} — you can view
        data and reports, but create, edit, delete and approval actions are disabled.
      </span>
    </div>
  )
}
