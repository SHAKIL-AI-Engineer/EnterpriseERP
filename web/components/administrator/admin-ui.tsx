"use client"

import * as React from "react"
import { IconLock } from "@tabler/icons-react"

import { useAuth } from "@/components/providers/auth-provider"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/** True when the signed-in user holds the SuperAdmin role. Admins get everything else. */
export function useIsSuperAdmin() {
    const { hasAnyRole } = useAuth()
    return hasAnyRole(["SuperAdmin"])
}

/** Roles only a SuperAdmin may grant (also enforced by the Auth service). */
export const PRIVILEGED_ROLES = ["SuperAdmin", "Admin"]

export function AdminPageHeader({
    title,
    description,
    actions,
    badge,
}: {
    title: string
    description?: string
    actions?: React.ReactNode
    badge?: React.ReactNode
}) {
    return (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
                <div className="flex items-center gap-2">
                    <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
                    {badge}
                </div>
                {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
    )
}

const TONES = {
    default: "bg-muted text-foreground",
    blue: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
    green: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    red: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    violet: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
} as const

export type AdminTone = keyof typeof TONES

export interface AdminStatItem {
    label: string
    value: React.ReactNode
    hint?: string
    icon: React.ElementType
    tone?: AdminTone
    onClick?: () => void
    active?: boolean
}

export function AdminStats({ items, loading, className }: { items: AdminStatItem[]; loading?: boolean; className?: string }) {
    return (
        <div className={cn("grid grid-cols-2 gap-3", items.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3", className)}>
            {items.map((item) => {
                const Icon = item.icon
                const body = (
                    <>
                        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", TONES[item.tone ?? "default"])}>
                            <Icon className="size-5" />
                        </span>
                        <span className="min-w-0">
                            <span className="block truncate text-xs font-medium text-muted-foreground">{item.label}</span>
                            <span className="block text-2xl font-semibold tabular-nums tracking-tight">
                                {loading ? <Skeleton className="mt-1 h-7 w-14" /> : item.value}
                            </span>
                            {item.hint && <span className="block truncate text-[11px] text-muted-foreground">{item.hint}</span>}
                        </span>
                    </>
                )
                const cls = cn(
                    "flex items-center gap-3 rounded-xl border bg-card p-4 text-left",
                    item.onClick && "transition-colors hover:bg-muted/40",
                    item.active && "border-primary ring-1 ring-primary",
                )
                return item.onClick ? (
                    <button key={item.label} type="button" onClick={item.onClick} className={cls}>
                        {body}
                    </button>
                ) : (
                    <div key={item.label} className={cls}>
                        {body}
                    </div>
                )
            })}
        </div>
    )
}

/** Card with an optional title row and toolbar, used for every admin table and list. */
export function AdminPanel({
    title,
    description,
    toolbar,
    footer,
    children,
    className,
}: {
    title?: React.ReactNode
    description?: React.ReactNode
    toolbar?: React.ReactNode
    footer?: React.ReactNode
    children: React.ReactNode
    className?: string
}) {
    return (
        <section className={cn("min-w-0 overflow-hidden rounded-xl border bg-card", className)}>
            {(title || toolbar) && (
                <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
                    {title && (
                        <div className="mr-auto min-w-0">
                            <h3 className="text-sm font-semibold">{title}</h3>
                            {description && <p className="text-xs text-muted-foreground">{description}</p>}
                        </div>
                    )}
                    {toolbar}
                </div>
            )}
            {children}
            {footer && <div className="border-t px-4 py-2.5 text-xs text-muted-foreground">{footer}</div>}
        </section>
    )
}

const PILL = {
    green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400",
    amber: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400",
    red: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400",
    blue: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400",
    violet: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-400",
    muted: "bg-muted text-muted-foreground ring-border",
} as const

export function StatusPill({ tone = "muted", children, dot }: { tone?: keyof typeof PILL; children: React.ReactNode; dot?: boolean }) {
    return (
        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset", PILL[tone])}>
            {dot && <span className="size-1.5 rounded-full bg-current" />}
            {children}
        </span>
    )
}

export function EmptyState({ icon: Icon, title, description, action }: { icon: React.ElementType; title: string; description?: string; action?: React.ReactNode }) {
    return (
        <div role="status" className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Icon className="size-5" />
            </span>
            <p className="text-sm font-medium">{title}</p>
            {description && <p className="max-w-md text-xs text-muted-foreground">{description}</p>}
            {action}
        </div>
    )
}

/** Shown instead of a SuperAdmin-only page to Admins; the server refuses these calls too. */
export function SuperAdminOnly({ feature }: { feature: string }) {
    return (
        <div className="rounded-xl border bg-card">
            <EmptyState
                icon={IconLock}
                title={`${feature} is for Superadmins`}
                description="Your Administrator account can manage users, roles, approvals and system operations. Ask a Superadmin if you need this changed."
            />
        </div>
    )
}

/** Coloured initials avatar; colour is stable per name. */
export function InitialsAvatar({ name, className }: { name: string; className?: string }) {
    const palette = [
        "bg-sky-500/15 text-sky-700 dark:text-sky-300",
        "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        "bg-violet-500/15 text-violet-700 dark:text-violet-300",
        "bg-amber-500/15 text-amber-700 dark:text-amber-300",
        "bg-rose-500/15 text-rose-700 dark:text-rose-300",
        "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
    ]
    const hash = Array.from(name).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?"
    return (
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold", palette[hash % palette.length], className)}>
            {initials}
        </span>
    )
}

export function formatAdminTime(value?: string | null) {
    if (!value) return "—"
    const utc = /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}Z`
    const d = new Date(utc)
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

/** "5 min ago", "3 h ago", "2 d ago", or a date. */
export function relativeTime(value?: string | null) {
    if (!value) return "Never"
    const utc = /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}Z`
    const t = new Date(utc).getTime()
    if (Number.isNaN(t)) return "—"
    const s = Math.max(0, (Date.now() - t) / 1000)
    if (s < 60) return "Just now"
    if (s < 3600) return `${Math.floor(s / 60)} min ago`
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`
    if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`
    return new Date(t).toLocaleDateString(undefined, { dateStyle: "medium" })
}
