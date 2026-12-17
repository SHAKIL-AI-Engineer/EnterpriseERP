"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { addMonths, format } from "date-fns"
import {
  IconBuildingBank,
  IconCalendarDollar,
  IconCheck,
  IconChartBar,
  IconEdit,
  IconFileSpreadsheet,
  IconFileText,
  IconListDetails,
  IconLoader2,
  IconLock,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUsers,
  IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { EmployeeLeavePicker, type EmployeeLeaveSelection } from "@/components/leave/employee-leave-picker"
import { PayrollPageHeader } from "@/components/payroll/payroll-page-header"
import { PayrollStatusBadge } from "@/components/payroll/payroll-status-badge"
import {
  AdvancedFilters,
  emptyOrgFilter,
  money,
  MONTHS,
  RejectDialog,
  resolveEmployeeFilter,
  StatTile,
  usePayrollCompanies,
  useSelection,
  type OrgFilter,
} from "@/components/payroll/payroll-entry-kit"
import { getHttpErrorMessage } from "@/lib/api-response"
import { payrollService } from "@/lib/services/payroll"
import type { SalaryAdvanceDto, SalaryAdvanceInstallmentDto, SalaryAdvanceListDto } from "@/lib/services/payroll-types"
import { REPORT_YEARS } from "@/lib/report-periods"
import { cn } from "@/lib/utils"

const MAX_INSTALLMENTS = 60
const monthLabel = (y?: number | null, m?: number | null) => (y && m ? `${MONTHS[m - 1].slice(0, 3)} ${y}` : "—")

interface AdvanceForm {
  id?: string
  employee: EmployeeLeaveSelection | null
  amount: string
  advanceDate: string
  /** Repay by a fixed monthly amount, or split into a number of months. */
  by: "amount" | "months"
  installment: string
  months: string
  /** yyyy-MM */
  startMonth: string
  remarks: string
}

const newForm = (): AdvanceForm => ({
  employee: null,
  amount: "",
  advanceDate: format(new Date(), "yyyy-MM-dd"),
  by: "months",
  installment: "",
  months: "1",
  startMonth: format(addMonths(new Date(), 1), "yyyy-MM"),
  remarks: "",
})

/** The repayment plan the form describes: the monthly installment, the months it runs and the last (smaller) one. */
function planOf(f: AdvanceForm) {
  const amount = Number(f.amount)
  if (!(amount > 0)) return null
  const installment = f.by === "months" ? Math.ceil(amount / Math.max(1, Math.floor(Number(f.months) || 0))) : Number(f.installment)
  if (!(installment > 0) || installment > amount) return { amount, installment, count: 0, last: 0, rows: [] as { label: string; amount: number }[] }
  const count = Math.ceil(amount / installment)
  const [y, m] = f.startMonth.split("-").map(Number)
  const rows: { label: string; amount: number }[] = []
  let left = amount
  for (let i = 0; i < Math.min(count, MAX_INSTALLMENTS + 1); i++) {
    const d = new Date(y, m - 1 + i, 1)
    const a = Math.min(left, installment)
    rows.push({ label: format(d, "MMM yyyy"), amount: a })
    left -= a
  }
  return { amount, installment, count, last: rows.at(-1)?.amount ?? 0, rows }
}

function Progress({ paid, total }: { paid: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0
  return (
    <div className="min-w-[110px]">
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", pct >= 100 ? "bg-emerald-500" : "bg-sky-500")} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">{money(paid)} repaid · {pct}%</div>
    </div>
  )
}

export default function AdvanceSalaryPage() {
  const router = useRouter()
  const { companies, companyId, setCompanyId, company, companyGuid } = usePayrollCompanies()
  const now = new Date()
  const [year, setYear] = React.useState<string>(String(now.getFullYear()))
  const [month, setMonth] = React.useState<string>("")
  const [status, setStatus] = React.useState("")
  const [openOnly, setOpenOnly] = React.useState(false)
  const [org, setOrg] = React.useState<OrgFilter>(emptyOrgFilter)

  const [data, setData] = React.useState<SalaryAdvanceListDto | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [exporting, setExporting] = React.useState(false)
  const [form, setForm] = React.useState<AdvanceForm | null>(null)
  const [rejecting, setRejecting] = React.useState<string[] | null>(null)
  const [schedule, setSchedule] = React.useState<{ advance: SalaryAdvanceDto; rows: SalaryAdvanceInstallmentDto[] | null } | null>(null)

  const rows = React.useMemo(() => data?.items ?? [], [data])
  const reviewable = rows.filter((r) => r.status === "Pending")
  const sel = useSelection(reviewable.map((r) => r.id))

  const load = React.useCallback(async () => {
    if (!companyGuid) return
    setLoading(true)
    try {
      const employee = await resolveEmployeeFilter(company?.id, org)
      setData(await payrollService.searchSalaryAdvances({
        companyId: companyGuid,
        year: year ? Number(year) : null,
        month: year && month ? Number(month) : null,
        status: status || null,
        openOnly,
        employee,
      }))
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't load salary advances"))
    } finally {
      setLoading(false)
    }
    // Status and advanced filters apply on "Apply"; company and period reload automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyGuid, year, month])

  React.useEffect(() => {
    load()
  }, [load])

  const review = async (ids: string[], approve: boolean, remarks?: string) => {
    setBusy(true)
    try {
      const r = await payrollService.reviewSalaryAdvances({ ids, approve, remarks: remarks ?? null })
      if (r.done > 0) toast.success(`${r.done} advance(s) ${approve ? "approved; installments scheduled" : "rejected"}`)
      if (r.messages.length > 0) toast.warning(r.messages.join(" "), { duration: 10000 })
      setRejecting(null)
      sel.clear()
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't review"))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (a: SalaryAdvanceDto) => {
    if (!window.confirm(`Delete advance ${a.advanceNo} for ${a.employeeName ?? a.employeeCode ?? "this employee"}?`)) return
    try {
      const n = await payrollService.batchDeleteSalaryAdvance([a.id])
      if (n > 0) toast.success("Advance deleted")
      else toast.error("Approved advances can't be deleted")
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't delete"))
    }
  }

  const openSchedule = async (advance: SalaryAdvanceDto) => {
    setSchedule({ advance, rows: null })
    try {
      const list = await payrollService.getSalaryAdvanceInstallments(advance.id)
      setSchedule({ advance, rows: list })
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't load the schedule"))
      setSchedule(null)
    }
  }

  const edit = (a: SalaryAdvanceDto) => {
    const count = a.installmentAmount > 0 ? Math.ceil(a.advanceAmount / a.installmentAmount) : 1
    const evenSplit = Math.ceil(a.advanceAmount / count) === a.installmentAmount
    setForm({
      id: a.id,
      employee: {
        entityId: a.employeeId, employeeCard: 0, employeeId: a.employeeCode ?? "", employeeName: a.employeeName ?? "",
        department: a.departmentName ?? "", designation: a.designationName ?? "",
      },
      amount: String(a.advanceAmount),
      advanceDate: a.advanceDate,
      by: evenSplit ? "months" : "amount",
      installment: String(a.installmentAmount),
      months: String(count),
      startMonth: a.deductionStartYear && a.deductionStartMonth
        ? `${a.deductionStartYear}-${String(a.deductionStartMonth).padStart(2, "0")}`
        : format(addMonths(new Date(), 1), "yyyy-MM"),
      remarks: a.remarks ?? "",
    })
  }

  const plan = form ? planOf(form) : null

  const save = async () => {
    if (!form || !companyGuid) return
    if (!form.employee) return toast.error("Choose an employee")
    if (!plan) return toast.error("Enter the advance amount")
    if (plan.count === 0) return toast.error("The monthly installment must be above 0 and not more than the advance")
    if (plan.count > MAX_INSTALLMENTS) return toast.error(`At most ${MAX_INSTALLMENTS} installments; raise the monthly amount`)
    if (!form.startMonth) return toast.error("Choose the first deduction month")
    if (form.startMonth < form.advanceDate.slice(0, 7)) return toast.error("Deductions can't start before the advance month")
    const [sy, sm] = form.startMonth.split("-").map(Number)
    const body = {
      companyId: companyGuid,
      advanceAmount: plan.amount,
      advanceDate: form.advanceDate,
      deductionStartYear: sy,
      deductionStartMonth: sm,
      installmentAmount: plan.installment,
      remarks: form.remarks.trim() || null,
    }
    setBusy(true)
    try {
      const saved = form.id
        ? await payrollService.updateSalaryAdvance(form.id, body)
        : await payrollService.createSalaryAdvance({ ...body, employeeId: form.employee.entityId, advanceNo: "" })
      toast.success(form.id ? "Advance updated" : `Advance ${saved?.advanceNo ?? ""} requested; approve it to start the deductions`)
      setForm(null)
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the advance"))
    } finally {
      setBusy(false)
    }
  }

  const exportSheet = async () => {
    setExporting(true)
    try {
      await payrollService.exportAdvanceSalarySheet({
        year: Number(year) || now.getFullYear(),
        month: Number(month) || now.getMonth() + 1,
        companyId: company?.id,
        companyGuid: companyGuid ?? undefined,
      })
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't export"))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 py-6">
      <PayrollPageHeader
        title="Advance Salary"
        description="Salary given in advance and repaid by monthly installments. Once approved, each month's installment is deducted when salary is processed."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => router.push("/management/payroll/advance-salary-sheet/entry")}><IconUsers className="size-4" /> Bulk entry</Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/management/payroll/advance-salary-sheet/summary")}><IconChartBar className="size-4" /> Summary</Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/management/payroll/advance-salary-sheet/bank-sheet")}><IconBuildingBank className="size-4" /> Bank sheet</Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/management/payroll/advance-salary-sheet/report")}><IconFileText className="size-4" /> Report</Button>
            <Button variant="outline" size="sm" onClick={exportSheet} disabled={exporting || !companyGuid}>
              {exporting ? <IconLoader2 className="size-4 animate-spin" /> : <IconFileSpreadsheet className="size-4" />} Export
            </Button>
            <Button size="sm" onClick={() => setForm(newForm())} disabled={!companyGuid}><IconPlus className="size-4" /> New advance</Button>
          </div>
        }
      />

      <div className="mx-6 space-y-3 rounded-xl border p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1 lg:col-span-2">
            <Label className="text-xs text-muted-foreground">Company</Label>
            <NativeSelect value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.companyNameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Given in year</Label>
            <NativeSelect value={year} onChange={(e) => { setYear(e.target.value); if (!e.target.value) setMonth("") }}>
              <option value="">All years</option>
              {REPORT_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Month</Label>
            <NativeSelect value={month} onChange={(e) => setMonth(e.target.value)} disabled={!year}>
              <option value="">Whole year</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Status</Label>
            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="Pending">Pending approval</option>
              <option value="Active">Active (repaying)</option>
              <option value="Closed">Closed (repaid)</option>
              <option value="Rejected">Rejected</option>
            </NativeSelect>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <Checkbox checked={openOnly} onCheckedChange={(v) => setOpenOnly(!!v)} /> Still owed only
          </label>
        </div>
        <AdvancedFilters companyNumericId={company?.id} value={org} onChange={setOrg} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => { setStatus(""); setOpenOnly(false); setOrg(emptyOrgFilter()) }}>Reset</Button>
          <Button onClick={load} disabled={loading || !companyGuid}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />} Apply filters
          </Button>
        </div>
      </div>

      <div className="mx-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile tone="amber" label="Pending approval" value={data?.pending ?? 0} />
        <StatTile tone="sky" label="Active advances" value={data?.active ?? 0} hint={`${data?.closed ?? 0} fully repaid`} />
        <StatTile tone="rose" label="Still owed" value={money(data?.totalBalance)} hint={`of ${money(data?.totalAdvanced)} given · ${money(data?.totalRepaid)} repaid`} />
        <StatTile tone="violet" label={`Due in ${format(now, "MMMM")}`} value={money(data?.dueThisMonth)} hint="deducted at salary processing" />
      </div>

      {sel.selected.size > 0 && (
        <div className="mx-6 flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-sm">
          <span className="font-medium">{sel.selected.size} selected</span>
          <Button size="sm" onClick={() => review([...sel.selected], true)} disabled={busy}><IconCheck className="size-4" /> Approve</Button>
          <Button size="sm" variant="outline" onClick={() => setRejecting([...sel.selected])} disabled={busy}><IconX className="size-4" /> Reject</Button>
          <Button size="sm" variant="ghost" onClick={sel.clear}>Clear</Button>
        </div>
      )}

      <div className="mx-6 overflow-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="w-10 px-3 py-2">
                <Checkbox checked={sel.all} onCheckedChange={(v) => sel.toggleAll(!!v)} disabled={reviewable.length === 0} aria-label="Select all pending" />
              </th>
              <th className="px-2 py-2 text-left font-medium">Advance</th>
              <th className="px-2 py-2 text-left font-medium">Employee</th>
              <th className="px-2 py-2 text-right font-medium">Amount</th>
              <th className="px-2 py-2 text-left font-medium">Repayment</th>
              <th className="px-2 py-2 text-left font-medium">Progress</th>
              <th className="px-2 py-2 text-right font-medium">Balance</th>
              <th className="px-2 py-2 text-left font-medium">Status</th>
              <th className="w-36" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">{loading ? "Loading…" : "No salary advances match the filters."}</td>
              </tr>
            )}
            {rows.map((a) => {
              const pending = a.status === "Pending"
              const active = a.status === "Approved" || a.status === "Running"
              return (
                <tr key={a.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <Checkbox checked={sel.selected.has(a.id)} onCheckedChange={(v) => sel.toggle(a.id, !!v)} disabled={!pending} aria-label="Select" />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2">
                    <button type="button" className="font-mono text-xs underline-offset-2 hover:underline" onClick={() => openSchedule(a)}>{a.advanceNo}</button>
                    <div className="text-xs text-muted-foreground">{format(new Date(a.advanceDate), "dd MMM yyyy")}</div>
                  </td>
                  <td className="px-2 py-2">
                    <div className="font-medium"><span className="font-mono">{a.employeeCode ?? "—"}</span> {a.employeeName}</div>
                    <div className="text-xs text-muted-foreground">{[a.departmentName, a.designationName].filter(Boolean).join(" · ")}</div>
                    {a.remarks && <div className="max-w-[220px] truncate text-xs text-muted-foreground" title={a.remarks}>{a.remarks}</div>}
                  </td>
                  <td className="px-2 py-2 text-right font-medium tabular-nums">{money(a.advanceAmount)}</td>
                  <td className="whitespace-nowrap px-2 py-2">
                    <div className="tabular-nums">{money(a.installmentAmount)} × {a.installmentCount ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">
                      {monthLabel(a.deductionStartYear, a.deductionStartMonth)} – {monthLabel(a.lastDueYear, a.lastDueMonth)}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    {pending || a.status === "Rejected" ? (
                      <span className="text-xs text-muted-foreground">{pending ? "Starts once approved" : "—"}</span>
                    ) : (
                      <>
                        <Progress paid={a.paidAmount} total={a.advanceAmount} />
                        <div className="text-[11px] text-muted-foreground">
                          {a.installmentsPaid ?? 0}/{a.installmentCount ?? 0} paid{active && a.nextDueYear ? ` · next ${monthLabel(a.nextDueYear, a.nextDueMonth)}` : ""}
                        </div>
                      </>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{a.status === "Rejected" ? "—" : money(a.balanceAmount)}</td>
                  <td className="px-2 py-2">
                    <PayrollStatusBadge status={a.status} />
                    {a.reviewRemarks && <div className="mt-0.5 max-w-[160px] truncate text-[11px] text-muted-foreground" title={a.reviewRemarks}>{a.reviewRemarks}</div>}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex justify-end gap-0.5">
                      <Button size="icon" variant="ghost" className="size-8" title="Installment schedule" aria-label="Installment schedule" onClick={() => openSchedule(a)}><IconListDetails className="size-4" /></Button>
                      {pending && (
                        <>
                          <Button size="icon" variant="ghost" className="size-8 text-emerald-600" title="Approve" aria-label="Approve" onClick={() => review([a.id], true)} disabled={busy}><IconCheck className="size-4" /></Button>
                          <Button size="icon" variant="ghost" className="size-8 text-rose-600" title="Reject" aria-label="Reject" onClick={() => setRejecting([a.id])} disabled={busy}><IconX className="size-4" /></Button>
                          <Button size="icon" variant="ghost" className="size-8" title="Edit" aria-label="Edit" onClick={() => edit(a)}><IconEdit className="size-4" /></Button>
                        </>
                      )}
                      {(pending || a.status === "Rejected") && (
                        <Button size="icon" variant="ghost" className="size-8" title="Delete" aria-label="Delete" onClick={() => remove(a)}><IconTrash className="size-4 text-destructive" /></Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Create / edit */}
      <Dialog open={!!form} onOpenChange={(o) => !o && !busy && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><IconCalendarDollar className="size-5" /> {form?.id ? "Edit advance" : "New salary advance"}</DialogTitle>
            <DialogDescription>
              Deductions start once it is approved. For many employees at once, use{" "}
              <button type="button" className="underline" onClick={() => router.push("/management/payroll/advance-salary-sheet/entry")}>Bulk entry</button>.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-4 md:grid-cols-[1fr_220px]">
              <div className="grid gap-3">
                {form.id ? (
                  <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                    <span className="font-mono">{form.employee?.employeeId}</span> {form.employee?.employeeName}
                  </div>
                ) : (
                  <EmployeeLeavePicker value={form.employee} onChange={(employee) => setForm({ ...form, employee })} companyEntityId={companyGuid} />
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Advance amount</Label>
                    <Input type="number" min={0} step={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0" />
                  </div>
                  <div className="space-y-1">
                    <Label>Given on</Label>
                    <Input type="date" value={form.advanceDate} onChange={(e) => e.target.value && setForm({ ...form, advanceDate: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Repay by</Label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([["months", "Number of months"], ["amount", "Fixed monthly amount"]] as const).map(([v, label]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setForm({ ...form, by: v })}
                        className={cn("rounded-md border px-2 py-1.5 text-xs", form.by === v ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted")}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {form.by === "months" ? (
                    <div className="space-y-1">
                      <Label>Months</Label>
                      <Input type="number" min={1} max={MAX_INSTALLMENTS} step={1} value={form.months} onChange={(e) => setForm({ ...form, months: e.target.value })} />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Label>Monthly installment</Label>
                      <Input type="number" min={0} step={1} value={form.installment} onChange={(e) => setForm({ ...form, installment: e.target.value })} />
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label>First deduction in salary of</Label>
                    <Input type="month" min={form.advanceDate.slice(0, 7)} value={form.startMonth} onChange={(e) => setForm({ ...form, startMonth: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Purpose</Label>
                  <Textarea value={form.remarks} maxLength={300} rows={2} onChange={(e) => setForm({ ...form, remarks: e.target.value })} placeholder="e.g. Medical treatment, family emergency" />
                </div>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3 text-sm">
                <div className="mb-2 text-xs font-medium text-muted-foreground">Repayment plan</div>
                {!plan || plan.count === 0 ? (
                  <p className="text-xs text-muted-foreground">Enter the amount and how to repay it to see the plan.</p>
                ) : (
                  <>
                    <div className="text-lg font-semibold tabular-nums">{money(plan.installment)}<span className="text-xs font-normal text-muted-foreground"> / month</span></div>
                    <div className={cn("text-xs", plan.count > MAX_INSTALLMENTS ? "text-destructive" : "text-muted-foreground")}>
                      {plan.count} installment(s){plan.last !== plan.installment ? `, last ${money(plan.last)}` : ""}
                      {plan.count > MAX_INSTALLMENTS ? ` (max ${MAX_INSTALLMENTS})` : ""}
                    </div>
                    <ol className="mt-2 max-h-56 space-y-0.5 overflow-y-auto text-xs">
                      {plan.rows.slice(0, MAX_INSTALLMENTS).map((r, i) => (
                        <li key={i} className="flex justify-between tabular-nums">
                          <span className="text-muted-foreground">{i + 1}. {r.label}</span>
                          <span>{money(r.amount)}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy}>{busy && <IconLoader2 className="size-4 animate-spin" />} {form?.id ? "Update" : "Request advance"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Installment schedule */}
      <Dialog open={!!schedule} onOpenChange={(o) => !o && setSchedule(null)}>
        <DialogContent className="sm:max-w-lg">
          {schedule && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">{schedule.advance.advanceNo} <PayrollStatusBadge status={schedule.advance.status} /></DialogTitle>
                <DialogDescription>
                  {schedule.advance.employeeCode} · {schedule.advance.employeeName} · {money(schedule.advance.advanceAmount)} given on{" "}
                  {format(new Date(schedule.advance.advanceDate), "dd MMM yyyy")}
                </DialogDescription>
              </DialogHeader>
              {schedule.advance.status !== "Pending" && schedule.advance.status !== "Rejected" && (
                <Progress paid={schedule.advance.paidAmount} total={schedule.advance.advanceAmount} />
              )}
              {schedule.rows === null ? (
                <div className="flex justify-center py-8"><IconLoader2 className="size-5 animate-spin text-muted-foreground" /></div>
              ) : schedule.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No installments{schedule.advance.status === "Rejected" ? ": the advance was rejected." : "."}</p>
              ) : (
                <div className="max-h-[50vh] overflow-y-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted/60 text-xs text-muted-foreground">
                      <tr><th className="px-3 py-1.5 text-left font-medium">#</th><th className="px-3 py-1.5 text-left font-medium">Salary month</th><th className="px-3 py-1.5 text-right font-medium">Amount</th><th className="px-3 py-1.5 text-left font-medium">Status</th></tr>
                    </thead>
                    <tbody>
                      {schedule.rows.map((r, i) => (
                        <tr key={r.id + i} className="border-t">
                          <td className="px-3 py-1.5 text-muted-foreground">{i + 1}</td>
                          <td className="px-3 py-1.5">
                            <span className="inline-flex items-center gap-1">{monthLabel(r.yearNo, r.monthNo)}{r.isLocked && <IconLock className="size-3 text-muted-foreground" aria-label="Salary month approved" />}</span>
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{money(r.installmentAmount)}</td>
                          <td className="px-3 py-1.5">
                            <span className={cn("text-xs", r.status === "Deducted" ? "text-emerald-600" : r.status === "Planned" ? "text-muted-foreground" : "text-amber-600")}>
                              {r.status === "Deducted" ? "Deducted" : r.status === "Planned" ? "Planned" : "Due"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {schedule.advance.remarks && <p className="text-xs text-muted-foreground">Purpose: {schedule.advance.remarks}</p>}
              {schedule.advance.reviewRemarks && <p className="text-xs text-muted-foreground">Rejected: {schedule.advance.reviewRemarks}</p>}
            </>
          )}
        </DialogContent>
      </Dialog>

      <RejectDialog
        open={!!rejecting}
        count={rejecting?.length ?? 0}
        busy={busy}
        onCancel={() => setRejecting(null)}
        onConfirm={(reason) => rejecting && review(rejecting, false, reason)}
      />
    </div>
  )
}
