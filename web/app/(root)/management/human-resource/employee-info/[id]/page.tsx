"use client"

import * as React from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import {
    IconUser,
    IconMail,
    IconPhone,
    IconCalendar,
    IconBriefcase,
    IconMapPin,
    IconUsers,
    IconBuildingBank,
    IconPhoneCall,
    IconArrowLeft,
    IconEdit,
    IconCircleCheckFilled,
    IconClock,
    IconLoader,
    IconId,
    IconHeartbeat,
    IconTimeline,
    IconHome,
    IconCash,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { NativeSelect } from "@/components/ui/native-select"
import { toBanglaBijoy } from "@/lib/bangla"
import { employeeService, type Employee } from "@/lib/services/employee"
import { EmployeeHistoryPanel } from "@/components/hr/employee-history-panel"
import { StatusChangeSheet } from "@/components/hr/status-change-sheet"
import { TransferSheet } from "@/components/hr/transfer-sheet"
import { toast } from "sonner"
import Link from "next/link"
import { format, intervalToDuration } from "date-fns"
import { cn } from "@/lib/utils"
import { EmployeeProfileImageLightbox } from "@/components/hr/employee-profile-image-lightbox"
import {
    EmployeeAttendancePanel,
    EmployeeChartsPanel,
    EmployeeSalaryPanel,
} from "@/components/hr/employee-monthly-summary"
import {
    EmployeeIncrementPanel,
    EmployeeLeavePanel,
} from "@/components/hr/employee-increment-leave-panels"

const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]

const SUMMARY_TABS = ["attendance", "salary", "chart"]

const TAB_TRIGGER_CLASS =
    "px-6 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm"

export default function EmployeeDetailsPage() {
    const params = useParams()
    const router = useRouter()
    const searchParams = useSearchParams()
    const id = params.id as string
    const companyIdParam = searchParams.get("companyId")
    const companyIdInt = companyIdParam ? parseInt(companyIdParam) : 0

    const [employee, setEmployee] = React.useState<Employee | null>(null)
    const [isLoading, setIsLoading] = React.useState(true)
    const [statusOpen, setStatusOpen] = React.useState(false)
    const [transferOpen, setTransferOpen] = React.useState(false)
    const [employeeOptions, setEmployeeOptions] = React.useState<
        import("@/lib/services/employee").EmployeeSimple[]
    >([])
    const [activeTab, setActiveTab] = React.useState("personal")
    const [summaryYear, setSummaryYear] = React.useState(() => new Date().getFullYear())
    const [summaryMonth, setSummaryMonth] = React.useState<number | "all">(
        () => new Date().getMonth() + 1,
    )

    const periodLabel =
        summaryMonth === "all" ? "All months" : MONTH_NAMES[summaryMonth - 1]

    const yearOptions = React.useMemo(() => {
        const currentYear = new Date().getFullYear()
        let startYear = currentYear - 10
        if (employee?.joinDate) {
            const joinYear = new Date(employee.joinDate).getFullYear()
            if (Number.isFinite(joinYear)) startYear = Math.min(startYear, joinYear)
        }
        const years: number[] = []
        for (let year = currentYear; year >= startYear; year -= 1) years.push(year)
        return years
    }, [employee?.joinDate])

    const showPeriodFilter = SUMMARY_TABS.includes(activeTab)

    React.useEffect(() => {
        if (!id || !companyIdInt) return
        const fetchEmployee = async () => {
            try {
                const data = await employeeService.getEmployee(id, companyIdInt)
                setEmployee(data)
                if (data.entityId) {
                    setEmployeeOptions([
                        {
                            id: data.id,
                            entityId: data.entityId,
                            employeeId: data.employeeId,
                            punchNumber: data.punchNumber,
                            fullNameEn: data.fullNameEn,
                            companyId: data.companyId,
                            companyEntityId: data.companyEntityId,
                        },
                    ])
                }
            } catch (error) {
                toast.error("Failed to load employee details")
                router.push("/management/human-resource/employee-info")
            } finally {
                setIsLoading(false)
            }
        }
        fetchEmployee()
    }, [id, companyIdInt, router])

    if (isLoading) {
        return (
            <div className="flex h-[80vh] items-center justify-center">
                <IconLoader className="h-8 w-8 animate-spin text-primary" />
            </div>
        )
    }

    if (!employee) return null

    return (
        <div className="p-4 md:p-8 space-y-8 w-full">
            {/* Header / Navigation */}
            <div className="flex items-center justify-between">
                <Button variant="ghost" className="gap-2" onClick={() => router.back()}>
                    <IconArrowLeft className="h-4 w-4" />
                    Back to List
                </Button>
                <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setStatusOpen(true)}>
                        Change status
                    </Button>
                    <Button variant="outline" onClick={() => setTransferOpen(true)}>
                        Transfer
                    </Button>
                    <Button className="gap-2" onClick={() => router.push(`/management/human-resource/employee-info/edit/${id}?companyId=${companyIdInt}`)}>
                        <IconEdit className="h-4 w-4" />
                        Edit Profile
                    </Button>
                </div>
            </div>

            {/* Profile Header Card */}
            <Card className="overflow-hidden border-none bg-linear-to-br from-card to-muted/40 shadow-xl">
                <div className="h-32 bg-primary/10 relative">
                    <div className="absolute -bottom-16 left-8 flex items-end gap-6">
                        <EmployeeProfileImageLightbox
                            imageUrl={employee.profileImageUrl}
                            name={employee.fullNameEn}
                            subtitle={
                                [employee.designationName, employee.departmentName]
                                    .filter(Boolean)
                                    .join(" · ") || undefined
                            }
                        />
                        <div className="pb-2">
                            <div className="flex items-center gap-3">
                                <h1 className="text-3xl font-bold tracking-tight text-foreground">{employee.fullNameEn}</h1>
                                <Badge variant="outline" className="flex items-center gap-1.5 h-7 px-3 bg-background/60 backdrop-blur-sm border-primary/20 text-primary font-semibold">
                                    {employee.status === "Active" ? <IconCircleCheckFilled className="h-3.5 w-3.5" /> : <IconClock className="h-3.5 w-3.5" />}
                                    {employee.status}
                                </Badge>
                            </div>
                            <p className="text-lg font-medium text-muted-foreground mt-1 flex items-center gap-2">
                                <IconBriefcase className="h-4 w-4" />
                                {employee.designationName}
                                {employee.designationName && employee.departmentName ? " · " : null}
                                {employee.departmentName}
                            </p>
                        </div>
                    </div>
                </div>
                <CardContent className="pt-20 pb-8 px-8">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
                        <InfoStat label="Employee ID" value={employee.employeeId} icon={IconUser} />
                        <InfoStat label="Joining Date" value={format(new Date(employee.joinDate), "dd MMM yyyy")} icon={IconCalendar} />
                        <InfoStat label="Phone" value={employee.phoneNumber || "N/A"} icon={IconPhone} />
                        <InfoStat label="Email" value={employee.email || "N/A"} icon={IconMail} />
                    </div>
                </CardContent>
            </Card>

            {/* Details Tabs */}
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                <div className="mb-6 overflow-x-auto">
                    <TabsList className="bg-muted/50 p-1 h-12 w-fit">
                        <TabsTrigger value="personal" className={TAB_TRIGGER_CLASS}>Personal Information</TabsTrigger>
                        <TabsTrigger value="attendance" className={TAB_TRIGGER_CLASS}>Attendance</TabsTrigger>
                        <TabsTrigger value="salary" className={TAB_TRIGGER_CLASS}>Salary Payment</TabsTrigger>
                        <TabsTrigger value="chart" className={TAB_TRIGGER_CLASS}>Chart</TabsTrigger>
                        <TabsTrigger value="increment" className={TAB_TRIGGER_CLASS}>Increment</TabsTrigger>
                        <TabsTrigger value="leave" className={TAB_TRIGGER_CLASS}>Leave</TabsTrigger>
                        <TabsTrigger value="salary-bank" className={TAB_TRIGGER_CLASS}>Salary & Bank</TabsTrigger>
                    </TabsList>
                </div>

                {showPeriodFilter && (
                    <div className="mb-6 flex flex-wrap items-end gap-4 rounded-xl border border-dashed bg-muted/30 p-4">
                        <div className="space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                                Year
                            </span>
                            <NativeSelect
                                value={String(summaryYear)}
                                onChange={(event) => setSummaryYear(Number(event.target.value))}
                                className="h-9 w-[140px] bg-background"
                                aria-label="Filter year"
                            >
                                {yearOptions.map((year) => (
                                    <option key={year} value={year}>
                                        {year}
                                    </option>
                                ))}
                            </NativeSelect>
                        </div>
                        <div className="space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                                Month
                            </span>
                            <NativeSelect
                                value={String(summaryMonth)}
                                onChange={(event) =>
                                    setSummaryMonth(
                                        event.target.value === "all"
                                            ? "all"
                                            : Number(event.target.value),
                                    )
                                }
                                className="h-9 w-[160px] bg-background"
                                aria-label="Filter month"
                            >
                                <option value="all">All Months</option>
                                {MONTH_NAMES.map((name, index) => (
                                    <option key={name} value={index + 1}>
                                        {name}
                                    </option>
                                ))}
                            </NativeSelect>
                        </div>
                        <div className="ml-auto text-xs text-muted-foreground">
                            Showing{" "}
                            <span className="font-semibold text-foreground">
                                {periodLabel} {summaryYear}
                            </span>{" "}
                            for{" "}
                            <span className="font-semibold text-foreground">
                                {employee.fullNameEn} ({employee.employeeId})
                            </span>
                        </div>
                    </div>
                )}

                <TabsContent value="personal">
                    <PersonalInformation employee={employee} companyId={companyIdInt || undefined} />
                </TabsContent>

                <TabsContent value="attendance" className="space-y-6">
                    <EmployeeAttendancePanel
                        companyEntityId={employee.companyEntityId}
                        employeeCode={employee.employeeId}
                        year={summaryYear}
                        month={summaryMonth}
                    />
                </TabsContent>

                <TabsContent value="salary" className="space-y-6">
                    <EmployeeSalaryPanel
                        companyEntityId={employee.companyEntityId}
                        employeeEntityId={employee.entityId}
                        employeeCode={employee.employeeId}
                        year={summaryYear}
                        month={summaryMonth}
                        bankName={employee.bankName}
                        bankBranchName={employee.bankBranchName}
                        bankAccountNo={employee.bankAccountNo}
                        bankAccountType={employee.bankAccountType}
                    />
                </TabsContent>

                <TabsContent value="chart" className="space-y-6">
                    <EmployeeChartsPanel
                        companyEntityId={employee.companyEntityId}
                        employeeEntityId={employee.entityId}
                        employeeCode={employee.employeeId}
                        year={summaryYear}
                        month={summaryMonth}
                    />
                </TabsContent>

                <TabsContent value="increment" className="space-y-6">
                    {employee.entityId && employee.companyEntityId ? (
                        <div className="flex justify-end">
                            <Button variant="outline" size="sm" asChild>
                                <Link href={`/management/payroll/increment-sheet/${employee.entityId}?company=${employee.companyEntityId}`}>
                                    Full increment details
                                </Link>
                            </Button>
                        </div>
                    ) : null}
                    <EmployeeIncrementPanel
                        companyEntityId={employee.companyEntityId}
                        employeeEntityId={employee.entityId}
                    />
                </TabsContent>

                <TabsContent value="leave" className="space-y-6">
                    <EmployeeLeavePanel
                        companyEntityId={employee.companyEntityId}
                        employeeEntityId={employee.entityId}
                    />
                </TabsContent>

                <TabsContent value="salary-bank" className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <Card className="border-none shadow-sm shadow-black/5">
                            <CardHeader><CardTitle className="text-lg font-bold flex items-center gap-2 text-primary"><IconBuildingBank className="h-5 w-5" />Salary Structure</CardTitle></CardHeader>
                            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
                                <div className="p-4 rounded-xl bg-primary/5 border border-primary/10">
                                    <p className="text-[10px] uppercase font-bold text-muted-foreground mb-1">Gross Salary</p>
                                    <p className="text-2xl font-black text-primary">৳ {(employee.grossSalary || 0).toLocaleString()}</p>
                                </div>
                                <div className="space-y-4">
                                    <DetailItem label="Basic Salary" value={`৳ ${(employee.basicSalary || 0).toLocaleString()}`} />
                                    <DetailItem label="House Rent" value={`৳ ${(employee.houseRent || 0).toLocaleString()}`} />
                                    <DetailItem label="Medical Allowance" value={`৳ ${(employee.medicalAllowance || 0).toLocaleString()}`} />
                                </div>
                                <div className="space-y-4">
                                    <DetailItem label="Conveyance" value={`৳ ${(employee.conveyance || 0).toLocaleString()}`} />
                                    <DetailItem label="Food Allowance" value={`৳ ${(employee.foodAllowance || 0).toLocaleString()}`} />
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="border-none shadow-sm shadow-black/5">
                            <CardHeader><CardTitle className="text-lg font-bold flex items-center gap-2 text-primary"><IconBuildingBank className="h-5 w-5" />Bank Account Details</CardTitle></CardHeader>
                            <CardContent className="space-y-4">
                                <DetailItem label="Bank Name" value={employee.bankName} />
                                <DetailItem label="Account Type" value={employee.bankAccountType} />
                                <DetailItem label="Account Number" value={employee.bankAccountNo} />
                                <DetailItem label="Routing Number" value={employee.bankRoutingNo} />
                                <DetailItem label="Branch Name" value={employee.bankBranchName} />
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

            </Tabs>

            {employee.entityId ? (
                <>
                    <StatusChangeSheet
                        open={statusOpen}
                        onOpenChange={setStatusOpen}
                        employeeId={employee.entityId}
                        employeeName={employee.fullNameEn}
                        companyId={companyIdInt || undefined}
                        onSuccess={() => {
                            employeeService
                                .getEmployee(id, companyIdInt)
                                .then(setEmployee)
                        }}
                    />
                    <TransferSheet
                        open={transferOpen}
                        onOpenChange={setTransferOpen}
                        employees={employeeOptions}
                        companyId={companyIdInt || undefined}
                        defaultEmployeeEntityId={employee.entityId}
                        onSuccess={() => {
                            employeeService
                                .getEmployee(id, companyIdInt)
                                .then(setEmployee)
                        }}
                    />
                </>
            ) : null}
        </div>
    )
}

interface InfoStatProps {
    label: string;
    value: string | number | null | undefined;
    icon: React.ElementType;
}

function InfoStat({ label, value, icon: Icon }: InfoStatProps) {
    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
            </div>
            <p className="text-sm font-bold text-foreground">{value}</p>
        </div>
    )
}

function DetailItem({ label, value, valueClassName }: { label: string, value: string | number | null | undefined, valueClassName?: string }) {
    const empty = value === undefined || value === null || String(value).trim() === ""
    return (
        <div className="min-w-0 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
            <p className={cn("text-sm font-medium wrap-break-word", empty ? "text-muted-foreground/60" : "text-foreground", valueClassName)}>
                {empty ? "—" : value}
            </p>
        </div>
    )
}

/* ------------------------------------------------------------------ Personal Information tab */

const PERSONAL_SECTIONS = [
    { id: "employee-information", label: "Employee information", icon: IconId },
    { id: "address", label: "Address", icon: IconHome },
    { id: "salary", label: "Salary", icon: IconCash },
    { id: "work-flow", label: "Work flow", icon: IconTimeline },
    { id: "work-organization", label: "Work organization", icon: IconBriefcase },
    { id: "emergency-contact", label: "Emergency contact", icon: IconPhoneCall },
] as const

type SectionId = (typeof PERSONAL_SECTIONS)[number]["id"]

const formatDate = (value?: string | null) => {
    if (!value) return undefined
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? undefined : format(d, "dd MMM yyyy")
}

/** "3 years 4 months" from a date to today. */
function durationSince(value?: string | null) {
    if (!value) return undefined
    const start = new Date(value)
    if (Number.isNaN(start.getTime()) || start > new Date()) return undefined
    const d = intervalToDuration({ start, end: new Date() })
    const parts = [
        d.years ? `${d.years} year${d.years > 1 ? "s" : ""}` : null,
        d.months ? `${d.months} month${d.months > 1 ? "s" : ""}` : null,
    ].filter(Boolean)
    return parts.length ? parts.join(" ") : "Less than a month"
}

const taka = (n?: number | null) => `৳ ${(n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`

function PersonalInformation({ employee, companyId }: { employee: Employee; companyId?: number }) {
    const [active, setActive] = React.useState<SectionId>("employee-information")

    React.useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
                if (visible[0]) setActive(visible[0].target.id as SectionId)
            },
            { rootMargin: "-20% 0px -65% 0px" },
        )
        PERSONAL_SECTIONS.forEach((s) => {
            const el = document.getElementById(s.id)
            if (el) observer.observe(el)
        })
        return () => observer.disconnect()
    }, [])

    const jump = (id: SectionId) => {
        setActive(id)
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })
    }

    const age = durationSince(employee.dateOfBirth)?.split(" month")[0]

    return (
        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
            <nav className="hidden lg:block">
                <div className="sticky top-20 space-y-1 rounded-xl border bg-card p-2">
                    {PERSONAL_SECTIONS.map((s) => (
                        <button
                            key={s.id}
                            type="button"
                            onClick={() => jump(s.id)}
                            className={cn(
                                "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                                active === s.id
                                    ? "bg-primary/10 font-semibold text-primary"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                        >
                            <s.icon className="size-4 shrink-0" />
                            {s.label}
                        </button>
                    ))}
                </div>
            </nav>

            <div className="min-w-0 space-y-6">
                <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
                    {PERSONAL_SECTIONS.map((s) => (
                        <Button key={s.id} size="sm" variant={active === s.id ? "secondary" : "outline"} className="shrink-0" onClick={() => jump(s.id)}>
                            {s.label}
                        </Button>
                    ))}
                </div>

                <ProfileSection id="employee-information" title="Employee information" icon={IconId}>
                    <FieldGroup title="Identity">
                        <DetailItem label="Full name (English)" value={employee.fullNameEn} />
                        <DetailItem label="Full name (Bangla)" value={employee.fullNameBn ? toBanglaBijoy(employee.fullNameBn) : undefined} valueClassName="font-sutonny text-lg leading-tight" />
                        <DetailItem label="Employee ID" value={employee.employeeId} valueClassName="font-mono" />
                        <DetailItem label="Punch number" value={employee.punchNumber} valueClassName="font-mono" />
                        <DetailItem label="Proximity card" value={employee.proximity} valueClassName="font-mono" />
                        <DetailItem label="NID number" value={employee.nid} valueClassName="font-mono" />
                    </FieldGroup>
                    <FieldGroup title="Personal">
                        <DetailItem label="Date of birth" value={formatDate(employee.dateOfBirth) && `${formatDate(employee.dateOfBirth)}${age ? ` (${age})` : ""}`} />
                        <DetailItem label="Gender" value={employee.gender} />
                        <DetailItem label="Religion" value={employee.religion} />
                        <DetailItem label="Blood group" value={employee.bloodGroup} />
                        <DetailItem label="Marital status" value={employee.maritalStatus} />
                        <DetailItem label="Education" value={[employee.educationLevel, employee.fieldOfStudy, employee.institution].filter(Boolean).join(", ")} />
                    </FieldGroup>
                    <FieldGroup title="Family and contact">
                        <DetailItem label="Father's name" value={employee.fatherNameEn} />
                        <DetailItem label="Mother's name" value={employee.motherNameEn} />
                        <DetailItem label="Spouse" value={[employee.spouseNameEn, employee.spouseOccupation].filter(Boolean).join(" · ")} />
                        <DetailItem label="Phone" value={employee.phoneNumber} />
                        <DetailItem label="Email" value={employee.email} />
                        <DetailItem label="Skills" value={employee.skills} />
                    </FieldGroup>
                </ProfileSection>

                <ProfileSection id="address" title="Address" icon={IconHome}>
                    <div className="grid gap-4 md:grid-cols-2">
                        <AddressCard
                            title="Present address"
                            line={employee.presentAddress}
                            lineBn={employee.presentAddressBn}
                            postOffice={employee.presentPostOfficeName}
                            postalCode={employee.presentPostalCode}
                            upazila={employee.presentUpazilaName}
                            district={employee.presentDistrictName}
                            division={employee.presentDivisionName}
                        />
                        <AddressCard
                            title="Permanent address"
                            line={employee.permanentAddress}
                            lineBn={employee.permanentAddressBn}
                            postOffice={employee.permanentPostOfficeName}
                            postalCode={employee.permanentPostalCode}
                            upazila={employee.permanentUpazilaName}
                            district={employee.permanentDistrictName}
                            division={employee.permanentDivisionName}
                        />
                    </div>
                </ProfileSection>

                <ProfileSection id="salary" title="Salary" icon={IconCash}>
                    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
                        <div className="flex flex-col justify-center rounded-xl border border-primary/15 bg-primary/5 p-5">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Gross salary</p>
                            <p className="mt-1 text-3xl font-black tabular-nums text-primary">{taka(employee.grossSalary)}</p>
                            <p className="mt-1 text-xs text-muted-foreground">per month · OT {employee.isOtEnabled ? "enabled" : "not enabled"}</p>
                        </div>
                        <div className="overflow-hidden rounded-xl border">
                            {[
                                ["Basic salary", employee.basicSalary],
                                ["House rent", employee.houseRent],
                                ["Medical allowance", employee.medicalAllowance],
                                ["Food allowance", employee.foodAllowance],
                                ["Conveyance", employee.conveyance],
                                ...(employee.otherAllowance ? [["Other allowance", employee.otherAllowance] as const] : []),
                            ].map(([label, value]) => (
                                <div key={label as string} className="flex items-center justify-between border-b px-4 py-2.5 text-sm last:border-b-0 odd:bg-muted/30">
                                    <span className="text-muted-foreground">{label}</span>
                                    <span className="font-medium tabular-nums">{taka(value as number)}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                    <FieldGroup title="Bank account">
                        <DetailItem label="Bank" value={employee.bankName} />
                        <DetailItem label="Branch" value={employee.bankBranchName} />
                        <DetailItem label="Account type" value={employee.bankAccountType} />
                        <DetailItem label="Account number" value={employee.bankAccountNo} valueClassName="font-mono" />
                        <DetailItem label="Routing number" value={employee.bankRoutingNo} valueClassName="font-mono" />
                    </FieldGroup>
                </ProfileSection>

                <ProfileSection
                    id="work-flow"
                    title="Work flow"
                    icon={IconTimeline}
                    description="Status changes and transfers, newest first. Use Change status or Transfer above to add one."
                >
                    {employee.entityId ? (
                        <EmployeeHistoryPanel employeeId={employee.entityId} companyId={companyId} />
                    ) : (
                        <p className="text-sm text-muted-foreground">No work flow history for this employee yet.</p>
                    )}
                </ProfileSection>

                <ProfileSection id="work-organization" title="Work organization" icon={IconBriefcase}>
                    <FieldGroup title="Placement">
                        <DetailItem label="Company" value={employee.companyName} />
                        <DetailItem label="Department" value={employee.departmentName} />
                        <DetailItem label="Section" value={employee.sectionName} />
                        <DetailItem label="Line" value={employee.lineName} />
                        <DetailItem label="Floor" value={employee.floorName} />
                        <DetailItem label="Group" value={employee.groupName} />
                    </FieldGroup>
                    <FieldGroup title="Position">
                        <DetailItem label="Designation" value={employee.designationName} />
                        <DetailItem label="Grade" value={employee.gradeName} />
                        <DetailItem label="Shift" value={employee.shiftName} />
                        <DetailItem label="Joining date" value={formatDate(employee.joinDate)} />
                        <DetailItem label="Length of service" value={durationSince(employee.joinDate)} />
                        <DetailItem label="Status" value={employee.status} />
                    </FieldGroup>
                </ProfileSection>

                <ProfileSection id="emergency-contact" title="Emergency contact" icon={IconHeartbeat}>
                    {employee.emergencyContactName || employee.emergencyContactPhone ? (
                        <div className="flex flex-col gap-4 rounded-xl border bg-muted/20 p-4 sm:flex-row sm:items-center">
                            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
                                <IconPhoneCall className="size-5" />
                            </div>
                            <div className="grid flex-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <DetailItem label="Name" value={employee.emergencyContactName} />
                                <DetailItem label="Relation" value={employee.emergencyContactRelation} />
                                <DetailItem label="Phone" value={employee.emergencyContactPhone} />
                                <DetailItem label="Address" value={employee.emergencyContactAddress} />
                            </div>
                            {employee.emergencyContactPhone && (
                                <Button asChild size="sm" variant="outline" className="shrink-0 gap-2">
                                    <a href={`tel:${employee.emergencyContactPhone}`}>
                                        <IconPhone className="size-4" />
                                        Call
                                    </a>
                                </Button>
                            )}
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground">No emergency contact recorded. Add one from Edit Profile.</p>
                    )}
                </ProfileSection>
            </div>
        </div>
    )
}

function ProfileSection({
    id,
    title,
    icon: Icon,
    description,
    children,
}: {
    id: SectionId
    title: string
    icon: React.ElementType
    description?: string
    children: React.ReactNode
}) {
    return (
        <Card id={id} className="scroll-mt-24 gap-0 shadow-none">
            <CardHeader className="border-b pb-4">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="size-4" />
                    </span>
                    {title}
                </CardTitle>
                {description && <CardDescription>{description}</CardDescription>}
            </CardHeader>
            <CardContent className="space-y-6 pt-5">{children}</CardContent>
        </Card>
    )
}

function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div className="space-y-3">
            <p className="text-xs font-semibold text-foreground/80">{title}</p>
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
        </div>
    )
}

function AddressCard({
    title,
    line,
    lineBn,
    postOffice,
    postalCode,
    upazila,
    district,
    division,
}: {
    title: string
    line?: string
    lineBn?: string
    postOffice?: string
    postalCode?: string
    upazila?: string
    district?: string
    division?: string
}) {
    const area = [upazila, district, division].filter(Boolean).join(", ")
    const post = [postOffice, postalCode].filter(Boolean).join(" - ")
    const empty = !line && !lineBn && !area && !post
    return (
        <div className="rounded-xl border bg-muted/20 p-4">
            <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-foreground/80">
                <IconMapPin className="size-4 text-primary" />
                {title}
            </p>
            {empty ? (
                <p className="text-sm text-muted-foreground">Not provided</p>
            ) : (
                <div className="space-y-3">
                    {line && <p className="text-sm leading-relaxed">{line}</p>}
                    {lineBn && <p className="font-sutonny text-base leading-relaxed text-muted-foreground">{toBanglaBijoy(lineBn)}</p>}
                    <div className="grid grid-cols-2 gap-3">
                        <DetailItem label="Upazila / District / Division" value={area} />
                        <DetailItem label="Post office" value={post} />
                    </div>
                </div>
            )}
        </div>
    )
}
