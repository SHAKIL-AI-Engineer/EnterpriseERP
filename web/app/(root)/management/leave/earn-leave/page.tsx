"use client"

import * as React from "react"
import { IconCoin } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { leaveService } from "@/lib/services/leave"
import { mergeLeaveTypesWithPolicies } from "@/lib/services/leave-helpers"
import { toast } from "sonner"
import { KitHeader, KitPage, Section } from "@/components/hr-kit/kit-ui"
import { LeaveAdvancedFilter, type LeaveFilterParams } from "@/components/leave/leave-advanced-filter"
import { LeavePermissionGate } from "@/components/leave/leave-permission-gate"
import { LeaveBalanceTable } from "@/components/leave/leave-balance-table"
import {
    EmployeeLeavePicker,
    type EmployeeLeaveSelection,
} from "@/components/leave/employee-leave-picker"

export default function EarnLeavePage() {
    const [selectedCompanyId, setSelectedCompanyId] = React.useState<string | undefined>()
    const [year, setYear] = React.useState(new Date().getFullYear())
    const [month, setMonth] = React.useState(new Date().getMonth() + 1)
    const [employee, setEmployee] = React.useState<EmployeeLeaveSelection | null>(null)
    const [leaveTypeId, setLeaveTypeId] = React.useState("")
    const [leaveTypes, setLeaveTypes] = React.useState<{ id: string; name: string }[]>([])
    const [summary, setSummary] = React.useState<Awaited<ReturnType<typeof leaveService.getEarnLeaveSummary>>>([])
    const [isLoading, setIsLoading] = React.useState(false)

    React.useEffect(() => {
        if (!selectedCompanyId) return
        Promise.all([
            leaveService.listLeaveTypes(selectedCompanyId),
            leaveService.listLeavePolicies(selectedCompanyId),
        ]).then(([types, policies]) => {
            const merged = mergeLeaveTypesWithPolicies(types, policies)
            setLeaveTypes(merged.map((x) => ({ id: x.type.id, name: x.type.leaveName })))
            if (merged[0]) setLeaveTypeId(merged[0].type.id)
        })
    }, [selectedCompanyId])

    const loadSummary = React.useCallback(async () => {
        if (!selectedCompanyId || !employee?.entityId) {
            setSummary([])
            return
        }
        setIsLoading(true)
        try {
            setSummary(
                await leaveService.getEarnLeaveSummary(employee.entityId, {
                    companyId: selectedCompanyId,
                    year,
                })
            )
        } catch {
            toast.error("Failed to load earn leave summary")
        } finally {
            setIsLoading(false)
        }
    }, [selectedCompanyId, employee, year])

    React.useEffect(() => {
        loadSummary()
    }, [loadSummary])

    const handleGenerate = async () => {
        if (!selectedCompanyId || !employee?.entityId || !leaveTypeId) return
        try {
            const result = await leaveService.generateEarnLeave({
                companyId: selectedCompanyId,
                employeeId: employee.entityId,
                leaveTypeId,
                yearNo: year,
                month,
            })
            toast.success(`Earned ${result.earnedDays} days`)
            loadSummary()
        } catch {
            toast.error("Generate earn leave failed")
        }
    }

    return (
        <KitPage>
            <KitHeader icon={IconCoin} title="Earn Leave" description="Earned leave (1 day per 18 working days) by employee and year." />
            <LeaveAdvancedFilter
                showYear
                onFilterChange={(filters: LeaveFilterParams) => {
                    setSelectedCompanyId(filters.companyEntityId)
                    if (filters.year) setYear(filters.year)
                }}
                isLoading={isLoading}
                initialYear={year}
            />
            <Section title="Employee">
                <EmployeeLeavePicker value={employee} onChange={setEmployee} />
            </Section>
            {employee && (
                <>
                    <LeavePermissionGate permission="EARN_LEAVE_GENERATE">
                        <Section title="Generate for month" bodyClassName="flex flex-wrap gap-4 items-end">
                                <div className="space-y-1">
                                    <Label>Leave type</Label>
                                    <NativeSelect value={leaveTypeId} onChange={(e) => setLeaveTypeId(e.target.value)}>
                                        {leaveTypes.map((t) => (
                                            <option key={t.id} value={t.id}>{t.name}</option>
                                        ))}
                                    </NativeSelect>
                                </div>
                                <div className="space-y-1">
                                    <Label>Month</Label>
                                    <NativeSelect value={String(month)} onChange={(e) => setMonth(Number(e.target.value))}>
                                        {Array.from({ length: 12 }, (_, i) => (
                                            <option key={i + 1} value={i + 1}>{new Date(2000, i, 1).toLocaleString("en", { month: "long" })}</option>
                                        ))}
                                    </NativeSelect>
                                </div>
                                <Button onClick={handleGenerate}>Generate</Button>
                        </Section>
                    </LeavePermissionGate>
                    <Section title={`Summary (${year})`}>
                        <LeaveBalanceTable balances={summary} />
                    </Section>
                </>
            )}
            {!employee && (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 py-14 text-center text-muted-foreground">
                    <IconCoin className="size-8 opacity-40" />
                    <p className="text-sm">Search and pick an employee to see and generate earn leave.</p>
                </div>
            )}
        </KitPage>
    )
}
