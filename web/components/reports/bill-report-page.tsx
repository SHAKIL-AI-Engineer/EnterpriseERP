"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconCalendar as CalendarIcon, IconFileSpreadsheet, IconLoader, IconRefresh, IconTrash, IconCalculator, IconReceipt } from "@tabler/icons-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { KitHeader, KitPage, StatCards } from "@/components/hr-kit/kit-ui"
import { ColumnDef } from "@tanstack/react-table"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { DataTable } from "@/components/data-table"
import { cn } from "@/lib/utils"
import { BillDto, BillResponseDto } from "@/lib/services/bill"
import { organogramService } from "@/lib/services/organogram"
import { useCompanyContext } from "@/components/providers/company-context"
import { DateRange } from "react-day-picker"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { HrReportExportButtons } from "@/components/reports/hr-report-export-buttons"

const BILL_LINKS = [
    { href: "/management/reports/tiffin-bill", label: "Tiffin" },
    { href: "/management/reports/holiday-bill", label: "Holiday" },
    { href: "/management/reports/night-bill", label: "Night" },
    { href: "/management/reports/ifter-bill", label: "Ifter" },
]

/** Switch between the bill reports (Tiffin / Holiday / Night / Ifter). */
function BillSwitcher() {
    const pathname = usePathname()
    return (
        <nav className="inline-flex flex-wrap rounded-lg border p-0.5 text-xs" aria-label="Bill type">
            {BILL_LINKS.map((l) => (
                <Link
                    key={l.href}
                    href={l.href}
                    className={cn(
                        "rounded-md px-3 py-1.5 font-medium",
                        pathname === l.href ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                    )}
                >
                    {l.label}
                </Link>
            ))}
        </nav>
    )
}

interface BillReportPageProps {
    title: string
    exportEndpoint: string
    service: {
        getAll: (params: any) => Promise<BillResponseDto>
        process: (data: any) => Promise<any>
        delete: (id: number) => Promise<any>
        deleteMultiple: (ids: number[]) => Promise<any>
        export: (params: any) => Promise<any>
    }
}

export function BillReportPage({ title, exportEndpoint, service }: BillReportPageProps) {
    const { activeCompanyId } = useCompanyContext()
    const [data, setData] = React.useState<BillDto[]>([])
    const [summary, setSummary] = React.useState<any>(null)
    const [payMode, setPayMode] = React.useState<"Daily" | "Salary">("Daily")
    const [isLoading, setIsLoading] = React.useState(true)
    const [isProcessing, setIsProcessing] = React.useState(false)
    const [isExporting, setIsExporting] = React.useState(false)
    const [selectedRows, setSelectedRows] = React.useState<BillDto[]>([])

    // Filters
    const [selectedDate, setSelectedDate] = React.useState<Date | undefined>(new Date())
    const [departmentId, setDepartmentId] = React.useState<string>("all")
    const [employeeType, setEmployeeType] = React.useState<string>("all")
    const [searchTerm, setSearchTerm] = React.useState("")
    const [departments, setDepartments] = React.useState<{ id: number; nameEn: string }[]>([])

    const buildExportParams = React.useCallback(async () => {
        if (!activeCompanyId) return null
        const dept = departments.find((d) => String(d.id) === departmentId)
        let departmentGuid: string | undefined
        if (departmentId !== "all" && dept) {
            const fullDept = await organogramService.getDepartments({ companyId: activeCompanyId })
            departmentGuid = fullDept.find((d) => d.id === dept.id)?.entityId
        }
        return {
            companyId: activeCompanyId,
            fromDate: format(selectedDate ?? new Date(), "yyyy-MM-dd"),
            toDate: format(selectedDate ?? new Date(), "yyyy-MM-dd"),
            departmentId: departmentGuid,
            employeeType: employeeType !== "all" ? employeeType : undefined,
            searchTerm: searchTerm.trim() || undefined,
        }
    }, [activeCompanyId, departmentId, departments, employeeType, searchTerm, selectedDate])

    const [exportParams, setExportParams] = React.useState<Record<string, string | undefined>>({})

    React.useEffect(() => {
        void buildExportParams().then((params) => {
            if (params) setExportParams(params)
        })
    }, [buildExportParams])

    async function fetchDepartments() {
        try {
            const depts = await organogramService.getDepartments()
            setDepartments(depts)
        } catch (error) {
            console.error("Failed to fetch departments", error)
        }
    }

    React.useEffect(() => {
        fetchDepartments()
    }, [])

    const fetchData = React.useCallback(async () => {
        if (!activeCompanyId) {
            setData([])
            setSummary(null)
            setIsLoading(false)
            return
        }
        setIsLoading(true)
        try {
            const dept = departments.find((d) => String(d.id) === departmentId)
            const params: {
                companyId: string
                fromDate: string
                toDate: string
                departmentId?: string
                searchTerm?: string
                employeeType?: string
            } = {
                companyId: activeCompanyId,
                fromDate: format(selectedDate ?? new Date(), "yyyy-MM-dd"),
                toDate: format(selectedDate ?? new Date(), "yyyy-MM-dd"),
            }
            if (departmentId !== "all" && dept) {
                const fullDept = await organogramService.getDepartments({ companyId: activeCompanyId })
                const match = fullDept.find((d) => d.id === dept.id)
                if (match?.entityId) params.departmentId = match.entityId
            }
            if (searchTerm.trim()) params.searchTerm = searchTerm
            if (employeeType !== "all") params.employeeType = employeeType

            const response = await service.getAll(params)
            setData(response.records)
            setSummary(response.summary)
            setPayMode(response.payMode ?? "Daily")
        } catch (error) {
            toast.error(`Failed to fetch ${title} data`)
        } finally {
            setIsLoading(false)
        }
    }, [selectedDate, departmentId, searchTerm, employeeType, service, title, activeCompanyId, departments])

    React.useEffect(() => {
        if (!activeCompanyId) return
        const timeoutId = setTimeout(() => {
            fetchData()
        }, 500)
        return () => clearTimeout(timeoutId)
    }, [fetchData, activeCompanyId])

    const handleProcess = async () => {
        if (!selectedDate) {
            toast.error("Please select a date")
            return
        }
        if (!activeCompanyId) {
            toast.error("Select a company first")
            return
        }

        setIsProcessing(true)
        try {
            const dept = departments.find((d) => String(d.id) === departmentId)
            let departmentGuid: string | undefined
            if (departmentId !== "all" && dept) {
                const fullDept = await organogramService.getDepartments({ companyId: activeCompanyId })
                departmentGuid = fullDept.find((d) => d.id === dept.id)?.entityId
            }
            await service.process({
                companyId: activeCompanyId,
                fromDate: format(selectedDate, "yyyy-MM-dd"),
                toDate: format(selectedDate, "yyyy-MM-dd"),
                departmentId: departmentGuid,
                employeeType: employeeType !== "all" ? employeeType : undefined,
                searchTerm: searchTerm.trim() || undefined,
            })
            toast.success(`${title} processed successfully`)
            fetchData()
        } catch (error) {
            toast.error(`Failed to process ${title}`)
        } finally {
            setIsProcessing(false)
        }
    }

    const handleExport = async () => {
        setIsExporting(true)
        try {
            if (!activeCompanyId) {
                toast.error("Select a company first")
                return
            }
            const dept = departments.find((d) => String(d.id) === departmentId)
            let departmentGuid: string | undefined
            if (departmentId !== "all" && dept) {
                const fullDept = await organogramService.getDepartments({ companyId: activeCompanyId })
                departmentGuid = fullDept.find((d) => d.id === dept.id)?.entityId
            }
            await service.export({
                companyId: activeCompanyId,
                fromDate: format(selectedDate ?? new Date(), "yyyy-MM-dd"),
                toDate: format(selectedDate ?? new Date(), "yyyy-MM-dd"),
                departmentId: departmentGuid,
                employeeType: employeeType !== "all" ? employeeType : undefined,
                searchTerm: searchTerm.trim() || undefined,
            })
            toast.success("Excel exported successfully")
        } catch (error) {
            toast.error("Export failed")
        } finally {
            setIsExporting(false)
        }
    }

    const handleDeleteMultiple = async () => {
        if (selectedRows.length === 0) return
        
        try {
            await service.deleteMultiple(selectedRows.map(r => r.id))
            toast.success("Records deleted successfully")
            fetchData()
            setSelectedRows([])
        } catch (error) {
            toast.error("Deletion failed")
        }
    }

    const columns: ColumnDef<BillDto>[] = [
        {
            accessorKey: "employeeId",
            header: "ID",
        },
        {
            accessorKey: "employeeName",
            header: "Name",
        },
        {
            accessorKey: "department",
            header: "Department",
        },
        {
            accessorKey: "designation",
            header: "Designation",
        },
        {
            accessorKey: "date",
            header: "Date",
            cell: ({ row }) => format(new Date(row.original.date), "dd MMM yyyy"),
        },
        {
            accessorKey: "shiftName",
            header: "Shift",
        },
        {
            accessorKey: "inTime",
            header: "In Time",
            cell: ({ row }) => row.original.inTime ? format(new Date(row.original.inTime), "HH:mm") : "-",
        },
        {
            accessorKey: "outTime",
            header: "Out Time",
            cell: ({ row }) => row.original.outTime ? format(new Date(row.original.outTime), "HH:mm") : "-",
        },
        ...(title.toLowerCase().includes("tiffin") ? [{
            accessorKey: "tiffinCount",
            header: "Tiffin Count",
            cell: ({ row }: any) => <span className="font-bold text-blue-600">{row.original.tiffinCount}</span>
        }] : []),
        {
            accessorKey: "amount",
            header: "Amount",
            cell: ({ row }) => (
                <span className="font-medium text-primary">
                    {row.original.amount.toLocaleString()}
                </span>
            ),
        },
        {
            accessorKey: "status",
            header: "Status",
            cell: ({ row }) => (
                <span className={cn(
                    "px-2 py-1 rounded-full text-[10px] font-bold uppercase",
                    row.original.status === "Approved" ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"
                )}>
                    {row.original.status}
                </span>
            ),
        },
    ]

    return (
        <KitPage className="pb-20">
            <KitHeader
                icon={IconReceipt}
                title={title}
                description={`Process and review ${title.toLowerCase()} by date, department and employee type.`}
                actions={
                <>
                    <HrReportExportButtons
                        variant="bill"
                        exportUrl={exportEndpoint}
                        params={exportParams}
                        filePrefix={`${exportEndpoint.replace(/-bills$/, "")}-${format(selectedDate ?? new Date(), "yyyyMMdd")}`}
                        disabled={!activeCompanyId || data.length === 0}
                    />
                    <Button
                        variant="outline"
                        onClick={handleExport}
                        disabled={isExporting || data.length === 0}
                        size="sm"
                    >
                        {isExporting ? <IconLoader className="mr-2 h-4 w-4 animate-spin" /> : <IconFileSpreadsheet className="mr-2 h-4 w-4" />}
                        CSV
                    </Button>
                    <Button 
                        onClick={handleProcess} 
                        disabled={isProcessing}
                        size="sm"
                    >
                        {isProcessing ? <IconLoader className="mr-2 h-4 w-4 animate-spin" /> : <IconCalculator className="mr-2 h-4 w-4" />}
                        Process Bills
                    </Button>
                </>
                }
            />

            {/* Tabs & Advanced Filters */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <BillSwitcher />
                <Tabs value={employeeType} onValueChange={setEmployeeType} className="w-full sm:w-[300px]">
                    <TabsList className="bg-muted/50">
                        <TabsTrigger value="all" className="data-[state=active]:bg-background">All</TabsTrigger>
                        <TabsTrigger value="staff" className="data-[state=active]:bg-background">Staff</TabsTrigger>
                        <TabsTrigger value="worker" className="data-[state=active]:bg-background">Worker</TabsTrigger>
                    </TabsList>
                </Tabs>
            </div>

            {payMode === "Salary" && (
                <div role="status" className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-4 py-3 text-sm">
                    <span className="font-medium">Paid in salary.</span>{" "}
                    <span className="text-muted-foreground">
                        The company&rsquo;s payroll policy adds this month&rsquo;s {title.toLowerCase()} amounts to salary, so do not pay them
                        daily. Process this sheet before processing salary; reprocess salary after any change here.
                    </span>
                </div>
            )}

            {/* Stats */}
            <StatCards
                className="lg:grid-cols-3"
                loading={isLoading}
                items={[
                    { key: "amt", label: "Total amount", value: `৳ ${(summary?.totalAmount ?? 0).toLocaleString("en-IN")}`, tone: "green", hint: "Accumulated for period" },
                    { key: "emp", label: "Employees", value: summary?.totalEmployees || 0, tone: "blue", hint: "Unique recipients" },
                    { key: "rec", label: "Records", value: summary?.totalRecords || 0, hint: "Processed occurrences" },
                ]}
            />

            {/* Filters */}
            <Card className="rounded-xl border shadow-none">
                <CardContent className="p-4 flex flex-wrap items-center gap-4">
                    <div className="flex-1 min-w-[200px]">
                        <label className="text-xs font-semibold text-muted-foreground mb-1 block uppercase">Search</label>
                        <Input
                            placeholder="Employee ID or Name..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="h-10"
                        />
                    </div>

                    <div className="w-full sm:w-[200px]">
                        <label className="text-xs font-semibold text-muted-foreground mb-1 block uppercase">Department</label>
                        <Select value={departmentId} onValueChange={setDepartmentId}>
                            <SelectTrigger className="h-10 w-full">
                                <SelectValue placeholder="All Departments" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Departments</SelectItem>
                                {departments.map((dept) => (
                                    <SelectItem key={dept.id} value={dept.id.toString()}>
                                        {dept.nameEn}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="flex-none">
                        <label className="text-xs font-semibold text-muted-foreground mb-1 block uppercase">Select Date</label>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button
                                    variant={"outline"}
                                    className={cn(
                                        "w-full sm:w-[200px] justify-start text-left font-normal h-10",
                                        !selectedDate && "text-muted-foreground"
                                    )}
                                >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {selectedDate ? format(selectedDate, "PPP") : <span>Pick a date</span>}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                                <Calendar
                                    autoFocus
                                    mode="single"
                                    selected={selectedDate}
                                    onSelect={setSelectedDate}
                                />
                            </PopoverContent>
                        </Popover>
                    </div>

                    <div className="flex items-end self-end h-10">
                        <Button 
                            variant="ghost" 
                            size="icon" 
                            onClick={fetchData} 
                            disabled={isLoading}
                            className="text-muted-foreground hover:text-primary transition-colors"
                        >
                            <IconRefresh className={cn("h-5 w-5", isLoading && "animate-spin")} />
                        </Button>
                    </div>
                </CardContent>
            </Card>

            {/* Table Area */}
            <Card className="min-w-0 overflow-hidden rounded-xl border shadow-none">
                <DataTable
                    data={data}
                    columns={columns}
                    isLoading={isLoading}
                    enableSelection={true}
                    onSelectionChange={setSelectedRows}
                    showActions={true}
                    onDeleteSelected={handleDeleteMultiple}
                    className="p-0 border-none rounded-none"
                />
            </Card>
        </KitPage>
    )
}
