"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconCheck, IconEdit, IconLoader2, IconLock, IconPlus, IconRefresh, IconTrash, IconX } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { EmployeeLeavePicker, type EmployeeLeaveSelection } from "@/components/leave/employee-leave-picker"
import { PayrollPageHeader } from "@/components/payroll/payroll-page-header"
import { PayrollStatusBadge } from "@/components/payroll/payroll-status-badge"
import {
  AdvancedFilters,
  emptyOrgFilter,
  money,
  RejectDialog,
  resolveEmployeeFilter,
  StatTile,
  usePayrollCompanies,
  useSelection,
  type OrgFilter,
} from "@/components/payroll/payroll-entry-kit"
import { getHttpErrorMessage } from "@/lib/api-response"
import { payrollService } from "@/lib/services/payroll"
import type { AllowanceBillDto, AllowanceBillListDto } from "@/lib/services/payroll-types"

const TYPES = [
  { value: "TiffinBill", label: "Tiffin bill" },
  { value: "NightBill", label: "Night bill" },
]
const typeLabel = (t: string) => TYPES.find((x) => x.value === t)?.label ?? t

const monthStart = () => format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), "yyyy-MM-dd")
const monthEnd = () => format(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0), "yyyy-MM-dd")

interface BillForm {
  id?: string
  employee: EmployeeLeaveSelection | null
  allowanceType: string
  billDate: string
  quantity: string
  rate: string
  remarks: string
}

const newForm = (): BillForm => ({
  employee: null,
  allowanceType: "TiffinBill",
  billDate: format(new Date(), "yyyy-MM-dd"),
  quantity: "1",
  rate: "",
  remarks: "",
})

export default function AllowanceBillsPage() {
  const { companies, companyId, setCompanyId, company, companyGuid } = usePayrollCompanies()
  const [fromDate, setFromDate] = React.useState(monthStart)
  const [toDate, setToDate] = React.useState(monthEnd)
  const [type, setType] = React.useState("")
  const [status, setStatus] = React.useState("")
  const [org, setOrg] = React.useState<OrgFilter>(emptyOrgFilter)

  const [data, setData] = React.useState<AllowanceBillListDto | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [form, setForm] = React.useState<BillForm | null>(null)
  const [rejecting, setRejecting] = React.useState<string[] | null>(null)

  const rows = React.useMemo(() => data?.items ?? [], [data])
  const reviewable = rows.filter((r) => r.status === "Pending" && !r.isLocked)
  const sel = useSelection(reviewable.map((r) => r.id))

  const load = React.useCallback(async () => {
    if (!companyGuid) return
    setLoading(true)
    try {
      const employee = await resolveEmployeeFilter(company?.id, org)
      setData(await payrollService.searchAllowanceBills({
        companyId: companyGuid, fromDate, toDate, allowanceType: type || null, status: status || null, employee,
      }))
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't load allowance bills"))
    } finally {
      setLoading(false)
    }
    // Filters apply on "Apply"; company and dates reload automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyGuid, fromDate, toDate])

  React.useEffect(() => {
    load()
  }, [load])

  const review = async (ids: string[], approve: boolean, remarks?: string) => {
    setBusy(true)
    try {
      const r = await payrollService.reviewAllowanceBills({ ids, approve, remarks: remarks ?? null })
      if (r.done > 0) toast.success(`${r.done} bill(s) ${approve ? "approved" : "rejected"}`)
      if (r.skipped > 0) toast.warning(`${r.skipped} skipped: ${r.messages.join(" ")}`)
      setRejecting(null)
      sel.clear()
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't review the bills"))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (bill: AllowanceBillDto) => {
    if (!window.confirm(`Delete the ${typeLabel(bill.allowanceType)} of ${bill.employeeCode ?? "this employee"} on ${bill.billDate}?`)) return
    try {
      await payrollService.deleteAllowanceBill(bill.id)
      toast.success("Allowance bill deleted")
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't delete the bill"))
    }
  }

  const edit = (b: AllowanceBillDto) =>
    setForm({
      id: b.id,
      employee: {
        entityId: b.employeeId, employeeCard: 0, employeeId: b.employeeCode ?? "", employeeName: b.employeeName ?? "",
        department: b.departmentName ?? "", designation: b.designationName ?? "",
      },
      allowanceType: b.allowanceType,
      billDate: b.billDate,
      quantity: String(b.quantity),
      rate: String(b.rate),
      remarks: b.remarks ?? "",
    })

  const save = async () => {
    if (!form || !companyGuid) return
    if (!form.employee) return toast.error("Choose an employee")
    const quantity = Number(form.quantity)
    const rate = Number(form.rate)
    if (!(quantity > 0)) return toast.error("Enter the quantity (days)")
    if (!(rate > 0)) return toast.error("Enter the rate")
    const body = {
      companyId: companyGuid, employeeId: form.employee.entityId, allowanceType: form.allowanceType, billDate: form.billDate,
      quantity, rate, amount: Math.round(quantity * rate * 100) / 100, remarks: form.remarks.trim() || null,
    }
    setBusy(true)
    try {
      if (form.id) await payrollService.updateAllowanceBill(form.id, body)
      else await payrollService.createAllowanceBill(body)
      toast.success(form.id ? "Allowance bill updated" : "Allowance bill created; it is paid in salary once approved")
      setForm(null)
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the bill"))
    } finally {
      setBusy(false)
    }
  }

  const formAmount = form ? (Number(form.quantity) || 0) * (Number(form.rate) || 0) : 0

  return (
    <div className="flex flex-col gap-5 py-6">
      <PayrollPageHeader
        title="Allowance Bills"
        description="Tiffin and night bills paid through salary. Approved bills in a month are added when that month's salary is processed."
        actions={
          <Button onClick={() => setForm(newForm())} disabled={!companyGuid}>
            <IconPlus className="size-4" /> New bill
          </Button>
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
            <Label className="text-xs text-muted-foreground">From</Label>
            <Input type="date" value={fromDate} onChange={(e) => e.target.value && setFromDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">To</Label>
            <Input type="date" value={toDate} onChange={(e) => e.target.value && setToDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Type</Label>
            <NativeSelect value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Status</Label>
            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </NativeSelect>
          </div>
        </div>
        <AdvancedFilters companyNumericId={company?.id} value={org} onChange={setOrg} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => { setType(""); setStatus(""); setOrg(emptyOrgFilter()); setFromDate(monthStart()); setToDate(monthEnd()) }}>
            Reset
          </Button>
          <Button onClick={load} disabled={loading || !companyGuid}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />} Apply filters
          </Button>
        </div>
      </div>

      <div className="mx-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile tone="amber" label="Pending" value={data?.pending ?? 0} hint={money(data?.pendingAmount)} />
        <StatTile tone="emerald" label="Approved" value={data?.approved ?? 0} hint={`${money(data?.approvedAmount)} to salary`} />
        <StatTile tone="rose" label="Rejected" value={data?.rejected ?? 0} />
        <StatTile tone="sky" label="Bills listed" value={rows.length} />
      </div>

      {sel.selected.size > 0 && (
        <div className="mx-6 flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-sm">
          <span className="font-medium">{sel.selected.size} selected</span>
          <Button size="sm" onClick={() => review([...sel.selected], true)} disabled={busy}>
            <IconCheck className="size-4" /> Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRejecting([...sel.selected])} disabled={busy}>
            <IconX className="size-4" /> Reject
          </Button>
          <Button size="sm" variant="ghost" onClick={sel.clear}>Clear</Button>
        </div>
      )}

      <div className="mx-6 overflow-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="w-10 px-3 py-2">
                <Checkbox checked={sel.all} onCheckedChange={(v) => sel.toggleAll(!!v)} disabled={reviewable.length === 0} aria-label="Select all pending bills" />
              </th>
              <th className="px-2 py-2 text-left font-medium">Date</th>
              <th className="px-2 py-2 text-left font-medium">Employee</th>
              <th className="px-2 py-2 text-left font-medium">Department / designation</th>
              <th className="px-2 py-2 text-left font-medium">Type</th>
              <th className="px-2 py-2 text-right font-medium">Days</th>
              <th className="px-2 py-2 text-right font-medium">Rate</th>
              <th className="px-2 py-2 text-right font-medium">Amount</th>
              <th className="px-2 py-2 text-left font-medium">Status</th>
              <th className="px-2 py-2 text-left font-medium">Remarks</th>
              <th className="w-32" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="px-3 py-10 text-center text-muted-foreground">
                  {loading ? "Loading…" : "No allowance bills match the filters."}
                </td>
              </tr>
            )}
            {rows.map((b) => {
              const canReview = b.status === "Pending" && !b.isLocked
              return (
                <tr key={b.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <Checkbox checked={sel.selected.has(b.id)} onCheckedChange={(v) => sel.toggle(b.id, !!v)} disabled={!canReview} aria-label="Select bill" />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2">{format(new Date(b.billDate), "dd MMM yyyy")}</td>
                  <td className="px-2 py-2">
                    <div className="font-medium"><span className="font-mono">{b.employeeCode ?? "—"}</span> {b.employeeName}</div>
                  </td>
                  <td className="px-2 py-2 text-xs text-muted-foreground">{b.departmentName ?? "—"}<br />{b.designationName ?? ""}</td>
                  <td className="px-2 py-2">{typeLabel(b.allowanceType)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{b.quantity}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(b.rate)}</td>
                  <td className="px-2 py-2 text-right font-medium tabular-nums">{money(b.amount)}</td>
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-1">
                      <PayrollStatusBadge status={b.status} />
                      {b.isLocked && <IconLock className="size-3.5 text-muted-foreground" aria-label="Salary month approved" />}
                    </div>
                  </td>
                  <td className="max-w-[200px] px-2 py-2 text-xs text-muted-foreground">
                    <div className="truncate" title={b.remarks ?? ""}>{b.remarks ?? ""}</div>
                    {b.reviewRemarks && <div className="truncate text-rose-600 dark:text-rose-400" title={b.reviewRemarks}>{b.reviewRemarks}</div>}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex justify-end gap-0.5">
                      {canReview && (
                        <>
                          <Button size="icon" variant="ghost" className="size-8 text-emerald-600" title="Approve" aria-label="Approve" onClick={() => review([b.id], true)} disabled={busy}>
                            <IconCheck className="size-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="size-8 text-rose-600" title="Reject" aria-label="Reject" onClick={() => setRejecting([b.id])} disabled={busy}>
                            <IconX className="size-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="size-8" title="Edit" aria-label="Edit" onClick={() => edit(b)}>
                            <IconEdit className="size-4" />
                          </Button>
                        </>
                      )}
                      {b.status !== "Approved" && !b.isLocked && (
                        <Button size="icon" variant="ghost" className="size-8" title="Delete" aria-label="Delete" onClick={() => remove(b)}>
                          <IconTrash className="size-4 text-destructive" />
                        </Button>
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
            <DialogTitle>{form?.id ? "Edit allowance bill" : "New allowance bill"}</DialogTitle>
            <DialogDescription>Amount = days × rate. It is paid in that month&rsquo;s salary once approved.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3">
              <EmployeeLeavePicker value={form.employee} onChange={(employee) => setForm({ ...form, employee })} companyEntityId={companyGuid} />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Type</Label>
                  <NativeSelect value={form.allowanceType} onChange={(e) => setForm({ ...form, allowanceType: e.target.value })}>
                    {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label>Bill date</Label>
                  <Input type="date" value={form.billDate} onChange={(e) => setForm({ ...form, billDate: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Days</Label>
                  <Input type="number" min={0.5} max={31} step={0.5} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Rate per day</Label>
                  <Input type="number" min={0} step={1} value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} />
                </div>
              </div>
              <div className="rounded-md bg-muted/40 px-3 py-2 text-sm">Amount: <span className="font-semibold">{money(formAmount)}</span></div>
              <div className="space-y-1">
                <Label>Remarks</Label>
                <Input value={form.remarks} maxLength={300} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy}>
              {busy && <IconLoader2 className="size-4 animate-spin" />} {form?.id ? "Update" : "Create"}
            </Button>
          </DialogFooter>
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
