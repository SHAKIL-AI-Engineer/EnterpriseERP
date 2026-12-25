"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconEdit, IconInfoCircle, IconLoader2, IconLock, IconPlus, IconRefresh, IconTrash } from "@tabler/icons-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { EmployeeLeavePicker, type EmployeeLeaveSelection } from "@/components/leave/employee-leave-picker"
import { PayrollPageHeader } from "@/components/payroll/payroll-page-header"
import {
  AdvancedFilters,
  emptyOrgFilter,
  money,
  MONTHS,
  resolveEmployeeFilter,
  StatTile,
  usePayrollCompanies,
  type OrgFilter,
} from "@/components/payroll/payroll-entry-kit"
import { getHttpErrorMessage } from "@/lib/api-response"
import { payrollService } from "@/lib/services/payroll"
import type { DeductionDto, DeductionListDto } from "@/lib/services/payroll-types"
import { cn } from "@/lib/utils"

/** Types that can be entered here. OT and Absent take hours / days; the amount is worked out at salary processing. */
const TYPES = [
  { value: "OT", label: "OT deduction", unit: "hours", hint: "OT hours × the employee's OT rate (never more than the OT earned)." },
  { value: "Absent", label: "Absent deduction", unit: "days", hint: "Days × the employee's per-day salary (whole or half days)." },
  { value: "Loan", label: "Loan", unit: null, hint: "A fixed amount." },
  { value: "Tax", label: "Tax", unit: null, hint: "A fixed amount." },
  { value: "ProvidentFund", label: "Provident fund", unit: null, hint: "A fixed amount." },
  { value: "Other", label: "Other", unit: null, hint: "A fixed amount." },
] as const
const EDITABLE = new Set<string>(TYPES.map((t) => t.value))
const meta = (t: string) =>
  TYPES.find((x) => x.value === t) ??
  (t === "EarlyDeparture" ? { value: t, label: "Early departure", unit: null, hint: "Set on Salary Process with Early Deduction." } : undefined)

const TYPE_TONE: Record<string, string> = {
  OT: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  Absent: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  Loan: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  Tax: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  ProvidentFund: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
}

interface DeductionForm {
  id?: string
  employee: EmployeeLeaveSelection | null
  deductionType: string
  yearNo: number
  monthNo: number
  quantity: string
  amount: string
  remarks: string
}

export interface DeductionsWorkspaceProps {
  title: string
  description: string
  /** Show and enter only this deduction type (e.g. "OT"); the type filter and type picker are hidden. */
  lockedType?: (typeof TYPES)[number]["value"]
}

/** Payroll deductions for a salary month: filters, totals, list, and add / edit. Used by Payroll → Deductions and Attendance → OT Deduction. */
export function DeductionsWorkspace({ title, description, lockedType }: DeductionsWorkspaceProps) {
  const now = new Date()
  const { companies, companyId, setCompanyId, company, companyGuid } = usePayrollCompanies()
  const [year, setYear] = React.useState(now.getFullYear())
  const [month, setMonth] = React.useState<number | "">(now.getMonth() + 1)
  const [typeFilter, setType] = React.useState("")
  const type = lockedType ?? typeFilter
  const [org, setOrg] = React.useState<OrgFilter>(emptyOrgFilter)

  const [data, setData] = React.useState<DeductionListDto | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [form, setForm] = React.useState<DeductionForm | null>(null)

  const load = React.useCallback(async (overrideType?: string) => {
    if (!companyGuid) return
    setLoading(true)
    try {
      const employee = await resolveEmployeeFilter(company?.id, org)
      const t = overrideType ?? type
      setData(await payrollService.searchDeductions({
        companyId: companyGuid, yearNo: year, monthNo: month === "" ? null : month, deductionType: t || null, employee,
      }))
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't load deductions"))
    } finally {
      setLoading(false)
    }
    // Type and advanced filters apply on "Apply"; company and month reload automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyGuid, year, month])

  React.useEffect(() => {
    load()
  }, [load])

  const rows = data?.items ?? []
  const summary = new Map((data?.summary ?? []).map((s) => [s.deductionType, s]))
  const total = (data?.summary ?? []).reduce((n, s) => n + s.amount, 0)

  const quickType = (t: string) => {
    setType(t)
    load(t)
  }
  const lockedMeta = lockedType ? meta(lockedType) : undefined
  const lockedSummary = lockedType ? summary.get(lockedType) : undefined
  const employeesAffected = new Set(rows.map((r) => r.employeeId)).size

  const openNew = (t: string = lockedType ?? "OT") =>
    setForm({
      employee: null, deductionType: t, yearNo: year, monthNo: month === "" ? now.getMonth() + 1 : month,
      quantity: "", amount: "", remarks: "",
    })

  const edit = (d: DeductionDto) =>
    setForm({
      id: d.id,
      employee: {
        entityId: d.employeeId, employeeCard: 0, employeeId: d.employeeCode ?? "", employeeName: d.employeeName ?? "",
        department: d.departmentName ?? "", designation: d.designationName ?? "",
      },
      deductionType: d.deductionType,
      yearNo: d.yearNo,
      monthNo: d.monthNo,
      quantity: d.quantity != null ? String(d.quantity) : "",
      amount: meta(d.deductionType)?.unit ? "" : String(d.amount),
      remarks: d.remarks ?? "",
    })

  const remove = async (d: DeductionDto) => {
    if (!window.confirm(`Delete this ${meta(d.deductionType)?.label ?? d.deductionType} of ${d.employeeCode ?? "the employee"}?`)) return
    try {
      await payrollService.deleteDeduction(d.id)
      toast.success("Deduction deleted. Reprocess the month's salary to apply it.")
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't delete the deduction"))
    }
  }

  const save = async () => {
    if (!form || !companyGuid) return
    if (!form.employee) return toast.error("Choose an employee")
    const m = meta(form.deductionType)
    const quantity = Number(form.quantity)
    const amount = Number(form.amount)
    if (m?.unit && !(quantity > 0)) return toast.error(`Enter the ${m.unit}`)
    if (!m?.unit && !(amount > 0)) return toast.error("Enter the amount")
    const body = {
      companyId: companyGuid, employeeId: form.employee.entityId, deductionType: form.deductionType,
      amount: m?.unit ? 0 : amount, quantity: m?.unit ? quantity : null,
      yearNo: form.yearNo, monthNo: form.monthNo, remarks: form.remarks.trim() || null,
    }
    setBusy(true)
    try {
      if (form.id) await payrollService.updateDeduction(form.id, body)
      else await payrollService.createDeduction(body)
      toast.success(m?.unit ? "Saved. The amount is calculated when the month's salary is processed." : "Deduction saved")
      setForm(null)
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the deduction"))
    } finally {
      setBusy(false)
    }
  }

  const formMeta = form ? meta(form.deductionType) : undefined
  const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() + 1 - i)

  return (
    <div className="flex flex-col gap-5 py-6">
      <PayrollPageHeader
        title={title}
        description={description}
        actions={
          <Button onClick={() => openNew()} disabled={!companyGuid}>
            <IconPlus className="size-4" /> {lockedMeta ? `New ${lockedMeta.label}` : "New deduction"}
          </Button>
        }
      />

      <div className="mx-6 space-y-3 rounded-xl border p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1 lg:col-span-2">
            <Label className="text-xs text-muted-foreground">Company</Label>
            <NativeSelect value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.companyNameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Year</Label>
            <NativeSelect value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Salary month</Label>
            <NativeSelect value={month === "" ? "" : String(month)} onChange={(e) => setMonth(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Whole year</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </NativeSelect>
          </div>
          {!lockedType && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Type</Label>
              <NativeSelect value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All types</option>
                {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                <option value="EarlyDeparture">Early departure (from salary process)</option>
              </NativeSelect>
            </div>
          )}
        </div>
        <AdvancedFilters companyNumericId={company?.id} value={org} onChange={setOrg} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => { setType(""); setOrg(emptyOrgFilter()) }}>Reset</Button>
          <Button onClick={() => load()} disabled={loading || !companyGuid}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />} Apply filters
          </Button>
        </div>
      </div>

      {lockedType ? (
        <div className="mx-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile tone="violet" label="Hours deducted" value={`${lockedSummary?.quantity ?? 0} h`} hint={`${lockedSummary?.count ?? 0} entries`} />
          <StatTile tone="rose" label="Amount" value={money(lockedSummary?.amount)} hint="Worked out at salary processing" />
          <StatTile tone="sky" label="Employees affected" value={String(employeesAffected)} hint="In the listed entries" />
          <StatTile
            tone="amber"
            label="Average per employee"
            value={`${employeesAffected ? Math.round(((lockedSummary?.quantity ?? 0) / employeesAffected) * 100) / 100 : 0} h`}
            hint="Hours deducted ÷ employees"
          />
        </div>
      ) : (
      /* Totals by type; click to filter. */
      <div className="mx-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <button type="button" onClick={() => quickType("OT")} className={cn("text-left", type === "OT" && "ring-2 ring-primary rounded-lg")}>
          <StatTile tone="violet" label="OT deduction" value={`${summary.get("OT")?.quantity ?? 0} h`} hint={money(summary.get("OT")?.amount)} />
        </button>
        <button type="button" onClick={() => quickType("Absent")} className={cn("text-left", type === "Absent" && "ring-2 ring-primary rounded-lg")}>
          <StatTile tone="rose" label="Absent deduction" value={`${summary.get("Absent")?.quantity ?? 0} days`} hint={money(summary.get("Absent")?.amount)} />
        </button>
        <button type="button" onClick={() => quickType("Loan")} className={cn("text-left", type === "Loan" && "ring-2 ring-primary rounded-lg")}>
          <StatTile tone="sky" label="Loan" value={money(summary.get("Loan")?.amount)} hint={`${summary.get("Loan")?.count ?? 0} entries`} />
        </button>
        <button type="button" onClick={() => quickType("Tax")} className={cn("text-left", type === "Tax" && "ring-2 ring-primary rounded-lg")}>
          <StatTile tone="amber" label="Tax" value={money(summary.get("Tax")?.amount)} hint={`${summary.get("Tax")?.count ?? 0} entries`} />
        </button>
        <button type="button" onClick={() => quickType("ProvidentFund")} className={cn("text-left", type === "ProvidentFund" && "ring-2 ring-primary rounded-lg")}>
          <StatTile tone="emerald" label="Provident fund" value={money(summary.get("ProvidentFund")?.amount)} hint={`${summary.get("ProvidentFund")?.count ?? 0} entries`} />
        </button>
        <button type="button" onClick={() => quickType("")} className={cn("text-left", type === "" && "ring-2 ring-primary rounded-lg")}>
          <StatTile tone="sky" label="All deductions" value={money(total)} hint={`${rows.length} entries listed`} />
        </button>
      </div>
      )}

      <p className="mx-6 flex items-start gap-2 rounded-md border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-muted-foreground">
        <IconInfoCircle className="mt-0.5 size-4 shrink-0 text-sky-600" />
        OT and Absent amounts are worked out from each employee&rsquo;s own OT rate and per-day salary when the month is processed, so they show
        &ldquo;at processing&rdquo; until then. After adding or changing a deduction for a processed month, reprocess that month&rsquo;s salary.
        Punishment fines are added from the Punishments page.
      </p>

      <div className="mx-6 overflow-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-3 py-2 text-left font-medium">Month</th>
              <th className="px-2 py-2 text-left font-medium">Employee</th>
              <th className="px-2 py-2 text-left font-medium">Department / designation</th>
              {!lockedType && <th className="px-2 py-2 text-left font-medium">Type</th>}
              <th className="px-2 py-2 text-right font-medium">{lockedMeta?.unit === "hours" ? "Hours" : lockedMeta?.unit === "days" ? "Days" : "Hours / days"}</th>
              <th className="px-2 py-2 text-right font-medium">Rate</th>
              <th className="px-2 py-2 text-right font-medium">Amount</th>
              <th className="px-2 py-2 text-left font-medium">Remarks</th>
              <th className="px-2 py-2 text-left font-medium">Added</th>
              <th className="w-24" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={lockedType ? 9 : 10} className="px-3 py-10 text-center text-muted-foreground">
                  {loading ? "Loading…" : lockedMeta ? `No ${lockedMeta.label}s match the filters.` : "No deductions match the filters."}
                </td>
              </tr>
            )}
            {rows.map((d) => {
              const m = meta(d.deductionType)
              const editable = EDITABLE.has(d.deductionType) && !d.isLocked
              const pendingAmount = !!m?.unit && d.rate == null
              return (
                <tr key={d.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="whitespace-nowrap px-3 py-2">{MONTHS[d.monthNo - 1]?.slice(0, 3)} {d.yearNo}</td>
                  <td className="px-2 py-2 font-medium"><span className="font-mono">{d.employeeCode ?? "—"}</span> {d.employeeName}</td>
                  <td className="px-2 py-2 text-xs text-muted-foreground">{d.departmentName ?? "—"}<br />{d.designationName ?? ""}</td>
                  {!lockedType && (
                    <td className="px-2 py-2">
                      <Badge variant="outline" className={TYPE_TONE[d.deductionType]}>{m?.label ?? d.deductionType}</Badge>
                    </td>
                  )}
                  <td className="px-2 py-2 text-right tabular-nums">{d.quantity != null ? `${d.quantity} ${m?.unit === "hours" ? "h" : "d"}` : "—"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{d.rate != null ? money(d.rate) : "—"}</td>
                  <td className="px-2 py-2 text-right font-medium tabular-nums">
                    {pendingAmount ? <span className="text-xs font-normal text-muted-foreground">at processing</span> : money(d.amount)}
                  </td>
                  <td className="max-w-[220px] truncate px-2 py-2 text-xs text-muted-foreground" title={d.remarks ?? ""}>{d.remarks ?? ""}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-xs text-muted-foreground">{d.createdAt ? format(new Date(d.createdAt), "dd MMM yyyy") : ""}</td>
                  <td className="px-2 py-2">
                    <div className="flex justify-end gap-0.5">
                      {d.isLocked && <IconLock className="m-2 size-4 text-muted-foreground" aria-label="Salary month approved" />}
                      {editable && (
                        <>
                          <Button size="icon" variant="ghost" className="size-8" title="Edit" aria-label="Edit" onClick={() => edit(d)}>
                            <IconEdit className="size-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="size-8" title="Delete" aria-label="Delete" onClick={() => remove(d)}>
                            <IconTrash className="size-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && !busy && setForm(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? `Edit ${lockedMeta?.label ?? "deduction"}` : `New ${lockedMeta?.label ?? "deduction"}`}</DialogTitle>
            <DialogDescription>{formMeta?.hint}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3">
              <EmployeeLeavePicker value={form.employee} onChange={(employee) => setForm({ ...form, employee })} companyEntityId={companyGuid} />
              {!lockedType && (
              <div className="space-y-1">
                <Label>Type</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setForm({ ...form, deductionType: t.value })}
                      className={cn(
                        "rounded-md border px-2 py-1.5 text-xs",
                        form.deductionType === t.value ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Salary month</Label>
                  <NativeSelect value={String(form.monthNo)} onChange={(e) => setForm({ ...form, monthNo: Number(e.target.value) })}>
                    {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label>Year</Label>
                  <NativeSelect value={String(form.yearNo)} onChange={(e) => setForm({ ...form, yearNo: Number(e.target.value) })}>
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </NativeSelect>
                </div>
              </div>
              {formMeta?.unit ? (
                <div className="space-y-1">
                  <Label>{formMeta.unit === "hours" ? "OT hours to deduct" : "Absent days to deduct"}</Label>
                  <Input
                    type="number"
                    min={formMeta.unit === "hours" ? 0.25 : 0.5}
                    max={formMeta.unit === "hours" ? 300 : 31}
                    step={formMeta.unit === "hours" ? 0.25 : 0.5}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label>Amount</Label>
                  <Input type="number" min={0} step={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                </div>
              )}
              <div className="space-y-1">
                <Label>Remarks</Label>
                <Input value={form.remarks} maxLength={300} onChange={(e) => setForm({ ...form, remarks: e.target.value })} placeholder="Why this deduction" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy}>
              {busy && <IconLoader2 className="size-4 animate-spin" />} {form?.id ? "Update" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
