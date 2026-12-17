"use client"

import * as React from "react"
import {
    IconChevronLeft,
    IconChevronRight,
    IconCreditCard,
    IconDownload,
    IconFileSpreadsheet,
    IconLoader,
    IconPrinter,
    IconReceipt,
    IconSearch,
    IconUsers,
    IconWallet,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import { NativeSelect } from "@/components/ui/native-select"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { payrollService, type MonthlySalarySheet } from "@/lib/services/payroll"
import { organogramService, type Department, type Section, type Designation, type Line } from "@/lib/services/organogram"
import { ManagementLegacyCompanySelect } from "@/components/hr/management-legacy-company-select"
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope"
import { getHttpErrorMessage } from "@/lib/api-response"
import { cn, getImageUrl } from "@/lib/utils"
import { toast } from "sonner"
import { REPORT_YEARS } from "@/lib/report-periods"

const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ label, value: i + 1 }))

/** Payroll record statuses (EmployeePayroll.Status). */
const STATUSES = ["Processed", "Approved", "Paid"]

const PER_PAGE = 4

const money = (value: number | undefined) =>
    `৳${(value ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const days = (value: number | undefined) => (value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })

function formatDate(value?: string) {
    if (!value) return "—"
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}

type CompanyHeader = { name: string; address?: string; phone?: string; email?: string; logo?: string }

export default function PaySlipListPage() {
    const now = new Date()
    const [year, setYear] = React.useState(now.getFullYear())
    const [month, setMonth] = React.useState(now.getMonth() + 1)
    const [searchTerm, setSearchTerm] = React.useState("")
    const [selectedCompanyId, setSelectedCompanyId] = React.useState<number | "All">("All")
    const [deptFilter, setDeptFilter] = React.useState<number | "All">("All")
    const [sectionFilter, setSectionFilter] = React.useState<number | "All">("All")
    const [designationFilter, setDesignationFilter] = React.useState<number | "All">("All")
    const [lineFilter, setLineFilter] = React.useState<number | "All">("All")
    const [statusFilter, setStatusFilter] = React.useState<string>("All")

    const [records, setRecords] = React.useState<MonthlySalarySheet[]>([])
    const [currentIndex, setCurrentIndex] = React.useState(0)
    const [isLoading, setIsLoading] = React.useState(false)
    const [hasSearched, setHasSearched] = React.useState(false)

    const [departments, setDepartments] = React.useState<Department[]>([])
    const [sections, setSections] = React.useState<Section[]>([])
    const [designations, setDesignations] = React.useState<Designation[]>([])
    const [lines, setLines] = React.useState<Line[]>([])

    const { companies } = useCompanyFilterScope()
    const company = React.useMemo<CompanyHeader>(() => {
        const c = selectedCompanyId === "All" ? undefined : companies.find((x) => x.id === selectedCompanyId)
        return {
            name: c?.companyNameEn ?? "Company",
            address: c?.addressEn || undefined,
            phone: c?.phoneNumber || undefined,
            email: c?.email || undefined,
            logo: getImageUrl(c?.logoPath) || undefined,
        }
    }, [companies, selectedCompanyId])

    const years = REPORT_YEARS

    React.useEffect(() => {
        if (selectedCompanyId !== "All") {
            organogramService.getDepartments({ companyId: selectedCompanyId }).then(setDepartments)
        } else {
            setDepartments([])
            setDeptFilter("All")
        }
    }, [selectedCompanyId])

    React.useEffect(() => {
        if (deptFilter !== "All") {
            organogramService.getSections({ departmentId: deptFilter }).then(setSections)
        } else {
            setSections([])
            setSectionFilter("All")
        }
    }, [deptFilter])

    React.useEffect(() => {
        if (sectionFilter !== "All") {
            organogramService.getDesignations({ sectionId: sectionFilter }).then(setDesignations)
            organogramService.getLines({ sectionId: sectionFilter }).then(setLines)
        } else {
            setDesignations([])
            setDesignationFilter("All")
            setLines([])
            setLineFilter("All")
        }
    }, [sectionFilter])

    const filterParams = () => ({
        year,
        month,
        companyId: selectedCompanyId === "All" ? undefined : selectedCompanyId,
        departmentId: deptFilter === "All" ? undefined : deptFilter,
        sectionId: sectionFilter === "All" ? undefined : sectionFilter,
        designationId: designationFilter === "All" ? undefined : designationFilter,
        lineId: lineFilter === "All" ? undefined : lineFilter,
        status: statusFilter === "All" ? undefined : statusFilter,
        searchTerm: searchTerm.trim() || undefined,
    })

    async function handleSearch() {
        if (selectedCompanyId === "All") {
            toast.error("Select a company first")
            return
        }
        setIsLoading(true)
        setHasSearched(true)
        setCurrentIndex(0)
        try {
            setRecords(await payrollService.getMonthlySheet(filterParams()))
        } catch (error) {
            setRecords([])
            toast.error(getHttpErrorMessage(error, "Failed to load payslips"))
        } finally {
            setIsLoading(false)
        }
    }

    function handlePayslipExport() {
        toast.promise(payrollService.exportIndividualPayslipsExcel(filterParams()), {
            loading: "Generating payslips...",
            success: "Payslips downloaded",
            error: "Failed to export payslips",
        })
    }

    function handleExport() {
        toast.promise(payrollService.exportPaySlips({ ...filterParams(), exportType: "master" }), {
            loading: "Preparing Excel report...",
            success: "Master salary sheet downloaded",
            error: "Failed to export salary sheet",
        })
    }

    const totals = React.useMemo(
        () => ({
            gross: records.reduce((s, r) => s + (r.grossSalary || 0), 0),
            deduction: records.reduce((s, r) => s + (r.totalDeduction || 0), 0),
            net: records.reduce((s, r) => s + (r.netPayable || 0), 0),
        }),
        [records],
    )

    const pageCount = Math.max(1, Math.ceil(records.length / PER_PAGE))
    const pageNo = Math.floor(currentIndex / PER_PAGE) + 1
    const visibleRecords = records.slice(currentIndex, currentIndex + PER_PAGE)
    const periodLabel = `${MONTHS[month - 1]?.label} ${year}`

    return (
        <div className="flex min-h-screen flex-col gap-6 bg-background py-6 print:gap-0 print:py-0">
            {/* Header */}
            <div className="flex flex-col justify-between gap-4 px-6 sm:flex-row sm:items-center print:hidden">
                <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <IconCreditCard className="size-5" />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">Payslip Management</h1>
                        <p className="text-sm text-muted-foreground">Review, export and print payslips — {PER_PAGE} per A4 page</p>
                    </div>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" className="gap-2" onClick={handleExport} disabled={!records.length}>
                        <IconFileSpreadsheet className="size-4" /> Master Sheet
                    </Button>
                    <Button variant="outline" className="gap-2" onClick={handlePayslipExport} disabled={!records.length}>
                        <IconDownload className="size-4" /> Export Payslips
                    </Button>
                    <Button className="gap-2" onClick={() => window.print()} disabled={!visibleRecords.length}>
                        <IconPrinter className="size-4" /> Print Page
                    </Button>
                </div>
            </div>

            {/* Filters */}
            <div className="px-6 print:hidden">
                <Card className="p-5 shadow-none">
                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Field label="Company">
                            <ManagementLegacyCompanySelect
                                value={selectedCompanyId === "All" ? "All" : String(selectedCompanyId)}
                                onChange={(value) => setSelectedCompanyId(value === "All" ? "All" : parseInt(value))}
                                allValue="All"
                            />
                        </Field>
                        <Field label="Month">
                            <NativeSelect value={month} onChange={(e) => setMonth(parseInt(e.target.value))}>
                                {MONTHS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                            </NativeSelect>
                        </Field>
                        <Field label="Year">
                            <NativeSelect value={year} onChange={(e) => setYear(parseInt(e.target.value))}>
                                {years.map((y) => <option key={y} value={y}>{y}</option>)}
                            </NativeSelect>
                        </Field>
                        <Field label="Payroll Status">
                            <NativeSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                                <option value="All">All Status</option>
                                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                            </NativeSelect>
                        </Field>
                        <Field label="Department">
                            <NativeSelect value={deptFilter} onChange={(e) => setDeptFilter(e.target.value === "All" ? "All" : parseInt(e.target.value))} disabled={selectedCompanyId === "All"}>
                                <option value="All">All Departments</option>
                                {departments.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
                            </NativeSelect>
                        </Field>
                        <Field label="Section">
                            <NativeSelect value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value === "All" ? "All" : parseInt(e.target.value))} disabled={deptFilter === "All"}>
                                <option value="All">All Sections</option>
                                {sections.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
                            </NativeSelect>
                        </Field>
                        <Field label="Designation">
                            <NativeSelect value={designationFilter} onChange={(e) => setDesignationFilter(e.target.value === "All" ? "All" : parseInt(e.target.value))} disabled={sectionFilter === "All"}>
                                <option value="All">All Designations</option>
                                {designations.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
                            </NativeSelect>
                        </Field>
                        <Field label="Line">
                            <NativeSelect value={lineFilter} onChange={(e) => setLineFilter(e.target.value === "All" ? "All" : parseInt(e.target.value))} disabled={sectionFilter === "All"}>
                                <option value="All">All Lines</option>
                                {lines.map((l) => <option key={l.id} value={l.id}>{l.nameEn}</option>)}
                            </NativeSelect>
                        </Field>
                        <div className="sm:col-span-2 lg:col-span-3">
                            <Field label="Search Employee">
                                <div className="relative">
                                    <IconSearch className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        placeholder="Employee ID or name"
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                                        className="pl-9"
                                    />
                                </div>
                            </Field>
                        </div>
                        <Button className="gap-2" onClick={handleSearch} disabled={isLoading}>
                            {isLoading ? <IconLoader className="size-4 animate-spin" /> : <IconSearch className="size-4" />}
                            Load Payslips
                        </Button>
                    </div>
                </Card>
            </div>

            {/* Totals + paging */}
            {hasSearched && records.length > 0 && (
                <div className="flex flex-col gap-4 px-6 print:hidden">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat icon={IconUsers} label="Employees" value={records.length.toLocaleString()} />
                        <Stat icon={IconWallet} label="Total Gross" value={money(totals.gross)} />
                        <Stat icon={IconReceipt} label="Total Deductions" value={money(totals.deduction)} tone="text-rose-600 dark:text-rose-400" />
                        <Stat icon={IconCreditCard} label="Total Net Payable" value={money(totals.net)} tone="text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
                        <p className="text-sm text-muted-foreground">
                            Showing <span className="font-semibold text-foreground">{currentIndex + 1}–{Math.min(currentIndex + PER_PAGE, records.length)}</span> of{" "}
                            <span className="font-semibold text-foreground">{records.length}</span> payslips · {periodLabel}
                        </p>
                        <div className="flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => setCurrentIndex((i) => Math.max(0, i - PER_PAGE))} disabled={currentIndex === 0}>
                                <IconChevronLeft className="size-4" /> Previous
                            </Button>
                            <Badge variant="secondary" className="px-3">Page {pageNo} of {pageCount}</Badge>
                            <Button variant="outline" size="sm" onClick={() => setCurrentIndex((i) => (i + PER_PAGE < records.length ? i + PER_PAGE : i))} disabled={currentIndex + PER_PAGE >= records.length}>
                                Next <IconChevronRight className="size-4" />
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Payslips */}
            <div className="px-6 pb-16 print:p-0">
                {isLoading ? (
                    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                        {Array.from({ length: PER_PAGE }, (_, i) => <Skeleton key={i} className="h-[560px] rounded-xl" />)}
                    </div>
                ) : visibleRecords.length > 0 ? (
                    <div className="payslip-grid grid grid-cols-1 gap-6 xl:grid-cols-2">
                        {visibleRecords.map((payslip) => (
                            <PayslipCard key={payslip.id} data={payslip} company={company} period={periodLabel} />
                        ))}
                    </div>
                ) : hasSearched ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card py-20 text-center">
                        <IconReceipt className="mb-3 size-10 text-muted-foreground" />
                        <h3 className="text-lg font-semibold">No payslips for {periodLabel}</h3>
                        <p className="max-w-md text-sm text-muted-foreground">
                            Process payroll for this month first, or clear the filters.
                        </p>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card py-20 text-center">
                        <IconCreditCard className="mb-3 size-10 text-muted-foreground" />
                        <h3 className="text-lg font-semibold">Choose a month and load payslips</h3>
                        <p className="text-sm text-muted-foreground">Payslips appear here, {PER_PAGE} per printed page.</p>
                    </div>
                )}
            </div>

            <style jsx global>{`
                @media print {
                    @page { size: A4; margin: 8mm; }
                    html, body { background: #fff !important; }
                    .payslip-grid { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 4mm !important; }
                    .payslip { break-inside: avoid; box-shadow: none !important; color: #0f172a !important; background: #fff !important; border-color: #94a3b8 !important; }
                    .payslip * { color: inherit; border-color: #cbd5e1 !important; }
                    .payslip .payslip-net { background: #f1f5f9 !important; }
                }
            `}</style>
        </div>
    )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="grid gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
            {children}
        </div>
    )
}

function Stat({ icon: Icon, label, value, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; tone?: string }) {
    return (
        <Card className="flex-row items-center gap-3 p-4 shadow-none">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="size-4" />
            </div>
            <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className={cn("text-sm font-semibold break-all tabular-nums sm:text-base", tone)}>{value}</p>
            </div>
        </Card>
    )
}

function PayslipCard({ data, company, period }: { data: MonthlySalarySheet; company: CompanyHeader; period: string }) {
    // Joiners and leavers are paid only for the days employed: list what was paid (the payslip's earnings
    // lines), not the monthly rates, so the lines add up to Total Earnings.
    const monthDays = data.periodDays ?? data.totalDays
    const paidDays = data.paidDays ?? monthDays
    const partial = paidDays < monthDays
    const pay = data.earned ?? {
        basic: data.basicSalary,
        houseRent: data.houseRent,
        medical: data.medicalAllowance,
        food: data.foodAllowance,
        conveyance: data.conveyance,
    }
    const earnedGross = pay.basic + pay.houseRent + pay.medical + pay.food + pay.conveyance
    const earnings = [
        { label: "Basic Salary", value: pay.basic },
        { label: "House Rent", value: pay.houseRent },
        { label: "Medical Allowance", value: pay.medical },
        { label: "Food Allowance", value: pay.food },
        { label: "Conveyance", value: pay.conveyance },
        { label: `Overtime (${days(data.otHours)} h${data.otRate ? ` × ${money(data.otRate)}` : ""})`, value: data.otAmount },
        { label: "Attendance Bonus", value: data.attendanceBonus },
        { label: "Tiffin Bill", value: data.tiffinBill },
        { label: "Night Bill", value: data.nightBill },
        { label: "Holiday Bill", value: data.holidayBill },
        { label: "Festival Bonus", value: data.festivalBonus },
        { label: "Leave Encashment", value: data.leaveEncashment },
    ].filter((row, i) => i === 0 || (row.value ?? 0) > 0)

    const listedEarnings = earnings.reduce((s, r) => s + (r.value ?? 0), 0)
    const otherEarnings = Math.round(((data.totalEarning || 0) - listedEarnings) * 100) / 100
    if (otherEarnings > 0) earnings.push({ label: "Other allowances", value: otherEarnings })

    // Salary actually paid (the five salary lines), shown as a subtotal before overtime, bonus and bills,
    // so Total Earnings reads as salary + extras.
    const salaryLabels = ["Basic Salary", "House Rent", "Medical Allowance", "Food Allowance", "Conveyance"]
    const salaryEnd = earnings.filter((r) => salaryLabels.includes(r.label)).length
    const earningRows: { label: string; value?: number; subtotal?: boolean }[] = [
        ...earnings.slice(0, salaryEnd),
        { label: partial ? `Salary (${paidDays} of ${monthDays} days)` : "Salary", value: Math.round(earnedGross * 100) / 100, subtotal: true },
        ...earnings.slice(salaryEnd),
    ]

    const deductions = [
        { label: `Absent (${days(data.absentDays)} days)`, value: data.absentDeduction },
        { label: "Late", value: data.lateDeduction },
        { label: "Salary Advance", value: data.advanceDeduction },
        { label: "Loan", value: data.loanDeduction },
        { label: "Income Tax", value: data.taxDeduction },
        { label: "Provident Fund", value: data.providentFund },
        { label: "Other", value: data.otherDeduction },
    ].filter((row) => (row.value ?? 0) > 0)

    // Anything the breakdown does not explain (e.g. stamp) stays visible so the totals always add up.
    const listedDeductions = deductions.reduce((s, r) => s + (r.value ?? 0), 0)
    const unlisted = Math.round(((data.totalDeduction || 0) - listedDeductions) * 100) / 100
    if (unlisted > 0) deductions.push({ label: "Other deductions", value: unlisted })

    const info: [string, string][] = [
        ["Employee ID", data.employeeId],
        ["Designation", data.designation || "—"],
        ["Department", data.department || "—"],
        ["Section / Line", [data.section, data.line].filter(Boolean).join(" / ") || "—"],
        ["Joining Date", formatDate(data.joinedDate)],
        ["Gross Salary", `${money(data.grossSalary)} / month`],
        ["Paid Period", partial && data.employmentStart && data.employmentEnd
            ? `${formatDate(data.employmentStart)} – ${formatDate(data.employmentEnd)}`
            : "Full month"],
        ["Payment", data.bankAccountNo ? `${data.bankName ? `${data.bankName} · ` : ""}${data.bankAccountNo}` : "Cash"],
    ]

    const attendance: [string, string, string?][] = [
        // Paid days of the month's calendar days (e.g. 12 / 31 for someone who joined on the 20th).
        [partial ? "Paid / Month" : "Days", partial ? `${paidDays} / ${monthDays}` : days(monthDays), partial ? "text-sky-700 dark:text-sky-400" : undefined],
        ["Working", days(data.workingDays)],
        ["Present", days(data.presentDays), "text-emerald-600 dark:text-emerald-400"],
        ["Absent", days(data.absentDays), "text-rose-600 dark:text-rose-400"],
        ["Leave", days(data.leaveDays)],
        ["Late", days(data.lateDays), "text-amber-600 dark:text-amber-400"],
        // Weekends and holidays inside the paid days (paid days not counted as working days).
        ["Holiday / Off", days(
            data.paidDays != null && data.workingDays != null
                ? Math.max(0, paidDays - data.workingDays)
                : (data.holidays || 0) + (data.weekendDays || 0),
        )],
        ["OT Hours", days(data.otHours)],
    ]

    return (
        <Card className="payslip gap-0 overflow-hidden p-0 shadow-sm">
            {/* Company */}
            <div className="flex items-start justify-between gap-4 border-b bg-muted/40 px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                    {company.logo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={company.logo} alt="" className="size-10 shrink-0 rounded-md object-contain" />
                    ) : (
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-sm font-bold text-primary">
                            {company.name.slice(0, 2).toUpperCase()}
                        </div>
                    )}
                    <div className="min-w-0">
                        <h2 className="truncate text-sm font-bold">{company.name}</h2>
                        {company.address && <p className="truncate text-[11px] text-muted-foreground">{company.address}</p>}
                    </div>
                </div>
                <div className="shrink-0 text-right">
                    <p className="text-xs font-bold tracking-wider uppercase">Payslip</p>
                    <p className="text-[11px] text-muted-foreground">{period}</p>
                    <Badge variant="outline" className="mt-1 h-5 text-[10px]">{data.status}</Badge>
                </div>
            </div>

            <CardContent className="space-y-4 px-5 py-4">
                {/* Employee */}
                <div>
                    <p className="text-base font-semibold leading-tight">{data.employeeName || data.employeeId}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
                        {info.map(([label, value]) => (
                            <div key={label} className="flex justify-between gap-2">
                                <dt className="text-muted-foreground">{label}</dt>
                                <dd className="truncate text-right font-medium">{value}</dd>
                            </div>
                        ))}
                    </dl>
                </div>

                {/* Attendance */}
                <div className="grid grid-cols-4 overflow-hidden rounded-lg border text-center sm:grid-cols-8">
                    {attendance.map(([label, value, tone], i) => (
                        <div key={label} className={cn("px-1 py-2", i > 0 && "border-l", i === 4 && "max-sm:border-l-0 max-sm:border-t", i > 4 && "max-sm:border-t")}>
                            <p className="text-[10px] text-muted-foreground">{label}</p>
                            <p className={cn("text-sm font-semibold tabular-nums", tone)}>{value}</p>
                        </div>
                    ))}
                </div>

                {/* Earnings / deductions */}
                <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                    <AmountTable title="Earnings" rows={earningRows} total={{ label: "Total Earnings", value: data.totalEarning }} tone="text-emerald-700 dark:text-emerald-400" />
                    <AmountTable title="Deductions" rows={deductions} total={{ label: "Total Deductions", value: data.totalDeduction }} tone="text-rose-700 dark:text-rose-400" empty="No deductions" />
                </div>

                {/* Net */}
                <div className="payslip-net flex items-center justify-between rounded-lg bg-primary/10 px-4 py-3">
                    <div>
                        <p className="text-xs font-semibold tracking-wider uppercase">Net Payable</p>
                        <p className="text-[11px] text-muted-foreground">
                            Gross salary {money(data.grossSalary)}
                        </p>
                    </div>
                    <p className="text-xl font-bold tabular-nums">{money(data.netPayable)}</p>
                </div>

                {/* Signatures */}
                <div className="grid grid-cols-2 gap-10 pt-8 text-center text-[10px] text-muted-foreground">
                    <div className="border-t pt-1.5">Employee Signature</div>
                    <div className="border-t pt-1.5">Authorized Signature</div>
                </div>
                <p className="text-center text-[10px] text-muted-foreground">
                    Computer-generated payslip · {company.name} · Printed {new Date().toLocaleDateString("en-GB")}
                </p>
            </CardContent>
        </Card>
    )
}

function AmountTable({
    title,
    rows,
    total,
    tone,
    empty,
}: {
    title: string
    rows: { label: string; value?: number; subtotal?: boolean }[]
    total: { label: string; value: number }
    tone: string
    empty?: string
}) {
    return (
        <div className="flex flex-col rounded-lg border">
            <p className={cn("border-b px-3 py-2 text-[11px] font-semibold tracking-wider uppercase", tone)}>{title}</p>
            <div className="flex-1 space-y-1.5 px-3 py-2">
                {rows.length ? (
                    rows.map((row) =>
                        row.subtotal ? (
                            <div key={row.label} className="-mx-3 flex justify-between gap-2 border-y bg-muted/20 px-3 py-1.5 font-semibold">
                                <span>{row.label}</span>
                                <span className="tabular-nums">{money(row.value)}</span>
                            </div>
                        ) : (
                            <div key={row.label} className="flex justify-between gap-2">
                                <span className="text-muted-foreground">{row.label}</span>
                                <span className="font-medium tabular-nums">{money(row.value)}</span>
                            </div>
                        ),
                    )
                ) : (
                    <p className="py-1 text-muted-foreground">{empty}</p>
                )}
            </div>
            <div className="flex justify-between gap-2 border-t bg-muted/40 px-3 py-2 font-semibold">
                <span>{total.label}</span>
                <span className="tabular-nums">{money(total.value)}</span>
            </div>
        </div>
    )
}
