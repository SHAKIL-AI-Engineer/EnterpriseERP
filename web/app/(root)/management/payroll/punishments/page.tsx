"use client"

import * as React from "react"
import { format, subMonths } from "date-fns"
import { IconCheck, IconEdit, IconGavel, IconLoader2, IconLock, IconPlus, IconRefresh, IconTrash, IconX } from "@tabler/icons-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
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
import type { PunishmentDto, PunishmentListDto, PunishmentRequest } from "@/lib/services/payroll-types"
import { cn } from "@/lib/utils"

const TYPES = [
  { value: "Warning", label: "Warning", tone: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300" },
  { value: "ShowCause", label: "Show cause", tone: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  { value: "Fine", label: "Fine", tone: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  { value: "Suspension", label: "Suspension", tone: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  { value: "Demotion", label: "Demotion", tone: "border-orange-500/40 bg-orange-500/10 text-orange-800 dark:text-orange-300" },
  { value: "Termination", label: "Termination", tone: "border-red-600/40 bg-red-600/10 text-red-700 dark:text-red-300" },
  { value: "Other", label: "Other", tone: "" },
]
const typeMeta = (t: string) => TYPES.find((x) => x.value === t)

interface PunishmentForm {
  id?: string
  employee: EmployeeLeaveSelection | null
  incidentDate: string
  punishmentType: string
  reason: string
  details: string
  hasFine: boolean
  fineAmount: string
  /** yyyy-MM */
  deductMonth: string
  suspensionFrom: string
  suspensionTo: string
}

const newForm = (): PunishmentForm => ({
  employee: null,
  incidentDate: format(new Date(), "yyyy-MM-dd"),
  punishmentType: "Warning",
  reason: "",
  details: "",
  hasFine: false,
  fineAmount: "",
  deductMonth: format(new Date(), "yyyy-MM"),
  suspensionFrom: "",
  suspensionTo: "",
})

export default function PunishmentsPage() {
  const { companies, companyId, setCompanyId, company, companyGuid } = usePayrollCompanies()
  const [fromDate, setFromDate] = React.useState(() => format(subMonths(new Date(), 3), "yyyy-MM-dd"))
  const [toDate, setToDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [type, setType] = React.useState("")
  const [status, setStatus] = React.useState("")
  const [org, setOrg] = React.useState<OrgFilter>(emptyOrgFilter)

  const [data, setData] = React.useState<PunishmentListDto | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [form, setForm] = React.useState<PunishmentForm | null>(null)
  const [rejecting, setRejecting] = React.useState<string[] | null>(null)
  const [viewing, setViewing] = React.useState<PunishmentDto | null>(null)

  const rows = React.useMemo(() => data?.items ?? [], [data])
  const reviewable = rows.filter((r) => r.status === "Pending")
  const sel = useSelection(reviewable.map((r) => r.id))

  const load = React.useCallback(async () => {
    if (!companyGuid) return
    setLoading(true)
    try {
      const employee = await resolveEmployeeFilter(company?.id, org)
      setData(await payrollService.searchPunishments({
        companyId: companyGuid, fromDate, toDate, punishmentType: type || null, status: status || null, employee,
      }))
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't load punishments"))
    } finally {
      setLoading(false)
    }
    // Type, status and advanced filters apply on "Apply"; company and dates reload automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyGuid, fromDate, toDate])

  React.useEffect(() => {
    load()
  }, [load])

  const review = async (ids: string[], approve: boolean, remarks?: string) => {
    setBusy(true)
    try {
      const r = await payrollService.reviewPunishments({ ids, approve, remarks: remarks ?? null })
      if (r.done > 0) toast.success(`${r.done} punishment(s) ${approve ? "approved" : "rejected"}`)
      if (r.skipped > 0) toast.warning(`${r.skipped} skipped: ${r.messages.join(" ")}`)
      setRejecting(null)
      sel.clear()
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't review"))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (p: PunishmentDto) => {
    if (!window.confirm(`Delete ${p.punishmentNo}?`)) return
    try {
      await payrollService.deletePunishment(p.id)
      toast.success("Punishment deleted")
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't delete"))
    }
  }

  const edit = (p: PunishmentDto) =>
    setForm({
      id: p.id,
      employee: {
        entityId: p.employeeId, employeeCard: 0, employeeId: p.employeeCode ?? "", employeeName: p.employeeName ?? "",
        department: p.departmentName ?? "", designation: p.designationName ?? "",
      },
      incidentDate: p.incidentDate,
      punishmentType: p.punishmentType,
      reason: p.reason,
      details: p.details ?? "",
      hasFine: p.fineAmount > 0,
      fineAmount: p.fineAmount > 0 ? String(p.fineAmount) : "",
      deductMonth: p.deductYear && p.deductMonth ? `${p.deductYear}-${String(p.deductMonth).padStart(2, "0")}` : format(new Date(), "yyyy-MM"),
      suspensionFrom: p.suspensionFrom ?? "",
      suspensionTo: p.suspensionTo ?? "",
    })

  const save = async () => {
    if (!form || !companyGuid) return
    if (!form.employee) return toast.error("Choose an employee")
    if (!form.reason.trim()) return toast.error("Enter the reason")
    const hasFine = form.punishmentType === "Fine" || form.hasFine
    const fine = hasFine ? Number(form.fineAmount) : 0
    if (hasFine && !(fine > 0)) return toast.error("Enter the fine amount")
    const [dy, dm] = form.deductMonth.split("-").map(Number)
    if (form.punishmentType === "Suspension" && (!form.suspensionFrom || !form.suspensionTo)) return toast.error("Enter the suspension dates")
    const body: PunishmentRequest = {
      companyId: companyGuid,
      employeeId: form.employee.entityId,
      incidentDate: form.incidentDate,
      punishmentType: form.punishmentType,
      reason: form.reason.trim(),
      details: form.details.trim() || null,
      fineAmount: fine,
      deductYear: hasFine ? dy : null,
      deductMonth: hasFine ? dm : null,
      suspensionFrom: form.punishmentType === "Suspension" ? form.suspensionFrom : null,
      suspensionTo: form.punishmentType === "Suspension" ? form.suspensionTo : null,
    }
    setBusy(true)
    try {
      const saved = form.id ? await payrollService.updatePunishment(form.id, body) : await payrollService.createPunishment(body)
      toast.success(form.id ? "Punishment updated" : `Punishment ${saved?.punishmentNo ?? ""} created; approve it to take effect`)
      setForm(null)
      await load()
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the punishment"))
    } finally {
      setBusy(false)
    }
  }

  const fineFor = (p: PunishmentDto) =>
    p.fineAmount > 0 ? (
      <div>
        <div className="font-medium tabular-nums">{money(p.fineAmount)}</div>
        <div className="text-[11px] text-muted-foreground">{p.deductMonth ? `${MONTHS[p.deductMonth - 1].slice(0, 3)} ${p.deductYear} salary` : ""}</div>
      </div>
    ) : (
      <span className="text-muted-foreground">—</span>
    )

  return (
    <div className="flex flex-col gap-5 py-6">
      <PayrollPageHeader
        title="Punishments"
        description="Disciplinary actions against employees. An approved punishment with a fine is deducted in the chosen salary month."
        actions={
          <Button onClick={() => setForm(newForm())} disabled={!companyGuid}>
            <IconPlus className="size-4" /> New punishment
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
            <Label className="text-xs text-muted-foreground">Incident from</Label>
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
          <Button variant="outline" onClick={() => { setType(""); setStatus(""); setOrg(emptyOrgFilter()) }}>Reset</Button>
          <Button onClick={load} disabled={loading || !companyGuid}>
            {loading ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />} Apply filters
          </Button>
        </div>
      </div>

      <div className="mx-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile tone="amber" label="Pending approval" value={data?.pending ?? 0} />
        <StatTile tone="emerald" label="Approved" value={data?.approved ?? 0} />
        <StatTile tone="rose" label="Rejected" value={data?.rejected ?? 0} />
        <StatTile tone="violet" label="Approved fines" value={money(data?.approvedFines)} hint="deducted in salary" />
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
              <th className="px-2 py-2 text-left font-medium">No.</th>
              <th className="px-2 py-2 text-left font-medium">Incident</th>
              <th className="px-2 py-2 text-left font-medium">Employee</th>
              <th className="px-2 py-2 text-left font-medium">Type</th>
              <th className="px-2 py-2 text-left font-medium">Reason</th>
              <th className="px-2 py-2 text-right font-medium">Fine</th>
              <th className="px-2 py-2 text-left font-medium">Status</th>
              <th className="w-32" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">{loading ? "Loading…" : "No punishments match the filters."}</td>
              </tr>
            )}
            {rows.map((p) => {
              const pending = p.status === "Pending"
              const t = typeMeta(p.punishmentType)
              return (
                <tr key={p.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <Checkbox checked={sel.selected.has(p.id)} onCheckedChange={(v) => sel.toggle(p.id, !!v)} disabled={!pending} aria-label="Select" />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2">
                    <button type="button" className="font-mono text-xs underline-offset-2 hover:underline" onClick={() => setViewing(p)}>{p.punishmentNo}</button>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2">{format(new Date(p.incidentDate), "dd MMM yyyy")}</td>
                  <td className="px-2 py-2">
                    <div className="font-medium"><span className="font-mono">{p.employeeCode ?? "—"}</span> {p.employeeName}</div>
                    <div className="text-xs text-muted-foreground">{[p.departmentName, p.designationName].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-2 py-2">
                    <Badge variant="outline" className={t?.tone}>{t?.label ?? p.punishmentType}</Badge>
                    {p.punishmentType === "Suspension" && p.suspensionFrom && (
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {format(new Date(p.suspensionFrom), "dd MMM")} – {p.suspensionTo ? format(new Date(p.suspensionTo), "dd MMM") : ""}
                      </div>
                    )}
                  </td>
                  <td className="max-w-[260px] px-2 py-2">
                    <div className="truncate" title={p.reason}>{p.reason}</div>
                    {p.reviewRemarks && <div className="truncate text-xs text-muted-foreground" title={p.reviewRemarks}>Review: {p.reviewRemarks}</div>}
                  </td>
                  <td className="px-2 py-2 text-right">{fineFor(p)}</td>
                  <td className="px-2 py-2">
                    <div className="flex items-center gap-1">
                      <PayrollStatusBadge status={p.status} />
                      {p.isLocked && <IconLock className="size-3.5 text-muted-foreground" aria-label="Fine month approved" />}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex justify-end gap-0.5">
                      {pending && (
                        <>
                          <Button size="icon" variant="ghost" className="size-8 text-emerald-600" title="Approve" aria-label="Approve" onClick={() => review([p.id], true)} disabled={busy}><IconCheck className="size-4" /></Button>
                          <Button size="icon" variant="ghost" className="size-8 text-rose-600" title="Reject" aria-label="Reject" onClick={() => setRejecting([p.id])} disabled={busy}><IconX className="size-4" /></Button>
                          <Button size="icon" variant="ghost" className="size-8" title="Edit" aria-label="Edit" onClick={() => edit(p)}><IconEdit className="size-4" /></Button>
                        </>
                      )}
                      {p.status !== "Approved" && (
                        <Button size="icon" variant="ghost" className="size-8" title="Delete" aria-label="Delete" onClick={() => remove(p)}><IconTrash className="size-4 text-destructive" /></Button>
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
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><IconGavel className="size-5" /> {form?.id ? "Edit punishment" : "New punishment"}</DialogTitle>
            <DialogDescription>It takes effect, and any fine is deducted, once approved.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3">
              <EmployeeLeavePicker value={form.employee} onChange={(employee) => setForm({ ...form, employee })} companyEntityId={companyGuid} />
              <div className="space-y-1">
                <Label>Punishment type</Label>
                <div className="grid grid-cols-4 gap-1.5">
                  {TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setForm({ ...form, punishmentType: t.value, hasFine: t.value === "Fine" ? true : form.hasFine })}
                      className={cn("rounded-md border px-2 py-1.5 text-xs", form.punishmentType === t.value ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted")}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Incident date</Label>
                  <Input type="date" max={format(new Date(), "yyyy-MM-dd")} value={form.incidentDate} onChange={(e) => setForm({ ...form, incidentDate: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Reason</Label>
                  <Input value={form.reason} maxLength={300} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Repeated late arrival" />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Details</Label>
                <Textarea value={form.details} maxLength={2000} rows={3} onChange={(e) => setForm({ ...form, details: e.target.value })} placeholder="What happened, witnesses, previous warnings…" />
              </div>
              {form.punishmentType === "Suspension" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Suspended from</Label>
                    <Input type="date" value={form.suspensionFrom} onChange={(e) => setForm({ ...form, suspensionFrom: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Suspended to</Label>
                    <Input type="date" value={form.suspensionTo} onChange={(e) => setForm({ ...form, suspensionTo: e.target.value })} />
                  </div>
                </div>
              )}
              <div className="rounded-lg border p-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Checkbox
                    checked={form.punishmentType === "Fine" || form.hasFine}
                    disabled={form.punishmentType === "Fine"}
                    onCheckedChange={(v) => setForm({ ...form, hasFine: !!v })}
                  />
                  Deduct a fine from salary
                </label>
                {(form.punishmentType === "Fine" || form.hasFine) && (
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label>Fine amount</Label>
                      <Input type="number" min={0} step={1} value={form.fineAmount} onChange={(e) => setForm({ ...form, fineAmount: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label>Deduct in salary of</Label>
                      <Input type="month" value={form.deductMonth} onChange={(e) => setForm({ ...form, deductMonth: e.target.value })} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy}>{busy && <IconLoader2 className="size-4 animate-spin" />} {form?.id ? "Update" : "Create"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="sm:max-w-lg">
          {viewing && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">{viewing.punishmentNo} <PayrollStatusBadge status={viewing.status} /></DialogTitle>
                <DialogDescription>
                  {viewing.employeeCode} · {viewing.employeeName} · {[viewing.departmentName, viewing.designationName].filter(Boolean).join(" · ")}
                </DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Type</dt><dd className="col-span-2">{typeMeta(viewing.punishmentType)?.label ?? viewing.punishmentType}</dd>
                <dt className="text-muted-foreground">Incident</dt><dd className="col-span-2">{format(new Date(viewing.incidentDate), "dd MMM yyyy")}</dd>
                <dt className="text-muted-foreground">Reason</dt><dd className="col-span-2">{viewing.reason}</dd>
                {viewing.details && (<><dt className="text-muted-foreground">Details</dt><dd className="col-span-2 whitespace-pre-wrap">{viewing.details}</dd></>)}
                {viewing.suspensionFrom && (<><dt className="text-muted-foreground">Suspension</dt><dd className="col-span-2">{viewing.suspensionFrom} to {viewing.suspensionTo}</dd></>)}
                <dt className="text-muted-foreground">Fine</dt><dd className="col-span-2">{fineFor(viewing)}</dd>
                <dt className="text-muted-foreground">Created</dt><dd className="col-span-2">{format(new Date(viewing.createdAt), "dd MMM yyyy HH:mm")}</dd>
                {viewing.reviewedAt && (<><dt className="text-muted-foreground">Reviewed</dt><dd className="col-span-2">{format(new Date(viewing.reviewedAt), "dd MMM yyyy HH:mm")}{viewing.reviewRemarks ? ` · ${viewing.reviewRemarks}` : ""}</dd></>)}
              </dl>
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
