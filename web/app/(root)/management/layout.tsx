"use client"

import { RouteGuard } from "@/components/auth/route-guard"
import { MANAGEMENT_ROLES } from "@/components/layout/data/sidebar-data"

export default function ManagementLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <RouteGuard requiredRoles={[...MANAGEMENT_ROLES, "IT Officer"]}>
      {children}
    </RouteGuard>
  )
}
