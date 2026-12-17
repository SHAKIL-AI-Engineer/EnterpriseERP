"use client"

import * as React from "react"
import { useParams, useRouter } from "next/navigation"
import {
    IconArrowLeft,
    IconArrowRight,
    IconBriefcase,
    IconCalendarEvent,
    IconCheck,
    IconCircleCheck,
    IconCircleDashed,
    IconCircleX,
    IconClock,
    IconFileDescription,
    IconLoader,
    IconPhone,
    IconPrinter,
    IconSend,
    IconUser,
    IconX,
} from "@tabler/icons-react"
import { format, differenceInCalendarDays, isValid } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { leaveService, type BackendLeaveBalance } from "@/lib/services/leave"
import { useAuth } from "@/components/providers/auth-provider"
import { LeaveStatusBadge } from "@/components/leave/leave-status-badge"
import { LeavePermissionGate } from "@/components/leave/leave-permission-gate"
import { useLeaveApplicationBundle } from "@/components/leave/leave-application-data"
import type { LeaveApplicationView } from "@/lib/services/leave-helpers"
import { cn } from "@/lib/utils"

function fmt(value: string | null | undefined, pattern = "dd MMM yyyy") {
    if (!value) return "—"
    const d = new Date(value)
    return isValid(d) ? format(d, pattern) : "—"
}

function initials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join("")
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
    return (
        <div className="rounded-xl border bg-muted/30 px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="mt-1 text-lg font-semibold leading-tight">{value}</p>
            {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
    )
}

function InfoRow({ icon: Icon, label, value }: { icon: typeof IconUser; label: string; value?: React.ReactNode }) {
    return (
        <div className="flex items-start gap-3">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="truncate text-sm font-medium">{value || "—"}</p>
            </div>
        </div>
    )
}

type TimelineItem = {
    key: string
    title: string
    state: "done" | "rejected" | "waiting" | "cancelled"
    at?: string | null
    note?: string | null
}

function buildTimeline(app: LeaveApplicationView): TimelineItem[] {
    const items: TimelineItem[] = [
        { key: "applied", title: "Application submitted", state: "done", at: app.appliedDate },
    ]
    const steps = [...(app.steps ?? [])].sort((a, b) => a.approvalLevel - b.approvalLevel)
    for (const step of steps) {
        items.push({
            key: step.id,
            title: `Level ${step.approvalLevel} approval`,
            state: step.status === "Approved" ? "done" : step.status === "Rejected" ? "rejected" : "waiting",
            at: step.actionAt,
            note: step.remarks,
        })
    }
    if (app.status === "Approved")
        items.push({ key: "final", title: "Leave approved", state: "done", at: app.approvedAt })
    else if (app.status === "Rejected")
        items.push({ key: "final", title: "Leave rejected", state: "rejected", at: app.rejectedAt, note: app.remarks })
    else if (app.status === "Cancelled")
        items.push({ key: "final", title: "Application cancelled", state: "cancelled", at: app.cancelledAt })
    else if (steps.length === 0)
        items.push({ key: "final", title: "Waiting for approval", state: "waiting" })
    return items
}

const timelineIcon = {
    done: <IconCircleCheck className="size-5 text-emerald-600 dark:text-emerald-400" />,
    rejected: <IconCircleX className="size-5 text-red-600 dark:text-red-400" />,
    cancelled: <IconCircleX className="size-5 text-muted-foreground" />,
    waiting: <IconCircleDashed className="size-5 text-amber-600 dark:text-amber-400" />,
}

function BalanceRow({ balance, highlight }: { balance: BackendLeaveBalance; highlight: boolean }) {
    const entitled = balance.entitledDays + balance.openingBalance + balance.carryForwardDays
    const used = balance.usedDays
    const pct = entitled > 0 ? Math.min(100, Math.round((used / entitled) * 100)) : 0
    return (
        <div className={cn("rounded-lg border px-3 py-2.5", highlight && "border-primary/50 bg-primary/5")}>
            <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium">{balance.leaveName || balance.leaveCode || "Leave"}</span>
                <span className="tabular-nums text-muted-foreground">
                    <span className="font-semibold text-foreground">{balance.balanceDays}</span> left of {entitled}
                </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                Used {used}
                {balance.pendingDays > 0 ? ` · Pending ${balance.pendingDays}` : ""}
            </p>
        </div>
    )
}

export default function LeaveApplicationDetailsPage() {
    const params = useParams()
    const router = useRouter()
    const id = params.id as string
    const { user } = useAuth()
    const { bundle, isLoading, error, reload } = useLeaveApplicationBundle(id)

    const [isActionLoading, setIsActionLoading] = React.useState(false)
    const [rejectOpen, setRejectOpen] = React.useState(false)
    const [rejectReason, setRejectReason] = React.useState("")

    React.useEffect(() => {
        if (error) {
            toast.error(error)
            router.push("/management/leave")
        }
    }, [error, router])

    const actorId = user?.id ?? ""

    const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
        if (!actorId) return
        setIsActionLoading(true)
        try {
            await action()
            toast.success(success)
            await reload()
        } catch {
            toast.error(failure)
        } finally {
            setIsActionLoading(false)
        }
    }

    const approve = () =>
        run(
            () => leaveService.approveLeaveApplication(id, { approvedBy: actorId, approverUserId: actorId }),
            "Leave approved",
            "Approval failed",
        )

    const reject = async () => {
        await run(
            () =>
                leaveService.rejectLeaveApplication(id, {
                    rejectedBy: actorId,
                    remarks: rejectReason.trim() || "Rejected",
                    approverUserId: actorId,
                }),
            "Leave rejected",
            "Rejection failed",
        )
        setRejectOpen(false)
        setRejectReason("")
    }

    const cancel = () =>
        run(() => leaveService.cancelLeaveApplication(id, actorId), "Application cancelled", "Cancel failed")

    if (isLoading && !bundle) {
        return (
            <div className="flex h-[50vh] items-center justify-center">
                <IconLoader className="size-8 animate-spin text-muted-foreground" />
            </div>
        )
    }
    if (!bundle) return null

    const { application: app, applicant, balances } = bundle
    const start = new Date(app.startDate)
    const end = new Date(app.endDate)
    const calendarDays = isValid(start) && isValid(end) ? differenceInCalendarDays(end, start) + 1 : app.totalDays
    const thisBalance = balances.find((b) => b.leaveTypeId === app.leaveTypeId)
    const timeline = buildTimeline(app)

    return (
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 md:px-6">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="ghost" className="gap-2 pl-0" onClick={() => router.back()}>
                    <IconArrowLeft className="size-4" /> Back
                </Button>
                <div className="flex flex-wrap gap-2">
                    {app.status === "Pending" && (
                        <>
                            <LeavePermissionGate permission="LEAVE_CANCEL">
                                <Button variant="outline" disabled={isActionLoading} onClick={cancel}>
                                    Cancel application
                                </Button>
                            </LeavePermissionGate>
                            <LeavePermissionGate permission="LEAVE_REJECT">
                                <Button
                                    variant="outline"
                                    className="gap-2 text-destructive hover:text-destructive"
                                    disabled={isActionLoading}
                                    onClick={() => setRejectOpen(true)}
                                >
                                    <IconX className="size-4" /> Reject
                                </Button>
                            </LeavePermissionGate>
                            <LeavePermissionGate permission="LEAVE_APPROVE">
                                <Button className="gap-2" disabled={isActionLoading} onClick={approve}>
                                    {isActionLoading ? <IconLoader className="size-4 animate-spin" /> : <IconCheck className="size-4" />}
                                    Approve
                                </Button>
                            </LeavePermissionGate>
                        </>
                    )}
                    <Button
                        variant="outline"
                        className="gap-2"
                        onClick={() => router.push(`/management/leave/application/${id}/export`)}
                    >
                        <IconPrinter className="size-4" /> Print form
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="space-y-6 lg:col-span-2">
                    {/* Summary */}
                    <Card className="overflow-hidden">
                        <CardHeader className="border-b bg-muted/20">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <LeaveStatusBadge status={app.status} />
                                    <h1 className="mt-2 text-2xl font-bold tracking-tight">{app.leaveTypeName}</h1>
                                    <p className="text-sm text-muted-foreground">
                                        Applied on {fmt(app.appliedDate, "dd MMM yyyy, hh:mm a")}
                                    </p>
                                </div>
                                {app.leaveCode && (
                                    <span className="rounded-md border px-2 py-1 font-mono text-xs text-muted-foreground">
                                        {app.leaveCode}
                                    </span>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-6 p-6">
                            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                                <Stat label="From" value={fmt(app.startDate)} sub={fmt(app.startDate, "EEEE")} />
                                <Stat label="To" value={fmt(app.endDate)} sub={fmt(app.endDate, "EEEE")} />
                                <Stat
                                    label="Leave days"
                                    value={`${app.totalDays} ${app.totalDays === 1 ? "day" : "days"}`}
                                    sub={
                                        app.isHalfDay
                                            ? `Half day${app.halfDayType ? ` (${app.halfDayType})` : ""}`
                                            : calendarDays !== app.totalDays
                                              ? `${calendarDays} calendar days`
                                              : undefined
                                    }
                                />
                                <Stat
                                    label="Balance left"
                                    value={thisBalance ? `${thisBalance.balanceDays} days` : "—"}
                                    sub={thisBalance ? `of ${thisBalance.entitledDays + thisBalance.openingBalance + thisBalance.carryForwardDays} this year` : "No balance set"}
                                />
                            </div>

                            <div>
                                <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
                                    <IconFileDescription className="size-4" /> Reason
                                </p>
                                {app.reason?.trim() ? (
                                    <p className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 text-sm">{app.reason}</p>
                                ) : (
                                    <p className="rounded-lg border border-dashed p-3 text-sm italic text-muted-foreground">
                                        No reason was given.
                                    </p>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Timeline */}
                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <IconSend className="size-4" /> Approval progress
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="p-6">
                            <ol className="relative space-y-6">
                                {timeline.map((item, i) => (
                                    <li key={item.key} className="relative flex gap-3">
                                        {i < timeline.length - 1 && (
                                            <span className="absolute left-[9.5px] top-6 h-[calc(100%+0.5rem)] w-px bg-border" aria-hidden />
                                        )}
                                        <span className="relative z-10 bg-card">{timelineIcon[item.state]}</span>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                                <p className="text-sm font-medium">{item.title}</p>
                                                <p className="text-xs text-muted-foreground tabular-nums">
                                                    {item.at ? fmt(item.at, "dd MMM yyyy, hh:mm a") : item.state === "waiting" ? "Pending" : ""}
                                                </p>
                                            </div>
                                            {item.note && <p className="mt-1 text-sm text-muted-foreground">{item.note}</p>}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </CardContent>
                    </Card>
                </div>

                <div className="space-y-6">
                    {/* Applicant */}
                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <IconUser className="size-4" /> Applicant
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-5 pt-6">
                            <div className="flex items-center gap-3">
                                <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/15 text-base font-semibold text-primary">
                                    {initials(app.employeeName)}
                                </div>
                                <div className="min-w-0">
                                    <p className="truncate font-semibold">{app.employeeName}</p>
                                    {applicant.nameBn && <p className="truncate text-sm text-muted-foreground">{applicant.nameBn}</p>}
                                    <p className="font-mono text-xs text-muted-foreground">{app.employeeId}</p>
                                </div>
                            </div>
                            <div className="grid gap-4">
                                <InfoRow icon={IconBriefcase} label="Designation" value={app.designation} />
                                <InfoRow
                                    icon={IconBriefcase}
                                    label="Department / Section"
                                    value={[app.department, applicant.section].filter(Boolean).join(" / ")}
                                />
                                <InfoRow icon={IconCalendarEvent} label="Joined" value={fmt(applicant.joinDate)} />
                                <InfoRow icon={IconPhone} label="Phone" value={applicant.phone} />
                            </div>
                            <Button
                                variant="outline"
                                className="w-full gap-2"
                                onClick={() => router.push(`/management/human-resource/employee-info/${app.employeeId}`)}
                            >
                                View profile <IconArrowRight className="size-4" />
                            </Button>
                        </CardContent>
                    </Card>

                    {/* Balances */}
                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <IconClock className="size-4" /> Leave balance {isValid(start) ? start.getFullYear() : ""}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2.5 pt-6">
                            {balances.length === 0 ? (
                                <p className="text-sm text-muted-foreground">No leave balances for this year.</p>
                            ) : (
                                balances.map((b) => (
                                    <BalanceRow key={b.id} balance={b} highlight={b.leaveTypeId === app.leaveTypeId} />
                                ))
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>

            <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Reject leave</DialogTitle>
                        <DialogDescription>
                            {app.employeeName} · {app.leaveTypeName}, {fmt(app.startDate)} – {fmt(app.endDate)}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="reject-reason">Reason (shown to the employee)</Label>
                        <Textarea
                            id="reject-reason"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="e.g. Production deadline in this week"
                            rows={3}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={isActionLoading}>
                            Keep pending
                        </Button>
                        <Button variant="destructive" onClick={reject} disabled={isActionLoading} className="gap-2">
                            {isActionLoading && <IconLoader className="size-4 animate-spin" />}
                            Reject leave
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
