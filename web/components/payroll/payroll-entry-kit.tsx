"use client"

import * as React from "react"
import { IconAdjustmentsHorizontal, IconChevronDown, IconSearch, IconX } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { headerCompany } from "@/lib/company-filter-scope"
import { companyService, type Company } from "@/lib/services/company"
import { employeeService } from "@/lib/services/employee"
import { organogramService, type Department, type Designation, type Line, type Section } from "@/lib/services/organogram"
import type { PayrollEmployeeFilter } from "@/lib/services/payroll-types"
import { cn } from "@/lib/utils"

export const money = (n: number | null | undefined) =>
  `৳${(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** Companies plus the selected one (legacy numeric id for HR, GUID for payroll). */
export function usePayrollCompanies() {
  const [companies, setCompanies] = React.useState<Company[]>([])
  const [companyId, setCompanyId] = React.useState("")
  React.useEffect(() => {
    companyService
      .getAll()
      .then((c) => {
        setCompanies(c)
        const initial = headerCompany(c)
        if (initial) setCompanyId(String(initial.id))
      })
      .catch(() => setCompanies([]))
  }, [])
  const company = companies.find((c) => String(c.id) === companyId)
  return { companies, companyId, setCompanyId, company, companyGuid: company?.entityId ?? "" }
}

export interface OrgFilter {
  departmentId: number | ""
  sectionId: number | ""
  designationId: number | ""
  lineId: number | ""
  search: string
}

export const emptyOrgFilter = (): OrgFilter => ({ departmentId: "", sectionId: "", designationId: "", lineId: "", search: "" })

export const orgFilterCount = (f: OrgFilter) =>
  [f.departmentId, f.sectionId, f.designationId, f.lineId].filter((v) => v !== "").length + (f.search.trim() ? 1 : 0)

/**
 * Turns the advanced filters into what payroll understands: department/section/designation/line become the ids of
 * the matching employees (looked up in HR, any status, so resigned employees still match); search stays text.
 */
export async function resolveEmployeeFilter(companyNumericId: number | undefined, f: OrgFilter): Promise<PayrollEmployeeFilter | null> {
  const search = f.search.trim() || null
  const hasOrg = f.departmentId !== "" || f.sectionId !== "" || f.designationId !== "" || f.lineId !== ""
  if (!hasOrg) return search ? { search } : null
  const page = await employeeService.getEmployeesPage({
    companyId: companyNumericId,
    departmentId: f.departmentId === "" ? undefined : f.departmentId,
    sectionId: f.sectionId === "" ? undefined : f.sectionId,
    designationId: f.designationId === "" ? undefined : f.designationId,
    page: 1,
    pageSize: 0,
  })
  let items = page.items ?? []
  if (f.lineId !== "") items = items.filter((e) => e.lineId === f.lineId)
  const employeeIds = items.map((e) => e.entityId).filter((id): id is string => !!id)
  return { employeeIds, search }
}

/** Collapsible "Advanced filters": department → section → designation / line, and employee search. */
export function AdvancedFilters({
  companyNumericId,
  value,
  onChange,
  children,
}: {
  companyNumericId?: number
  value: OrgFilter
  onChange: (next: OrgFilter) => void
  /** Page-specific filters shown in the same panel. */
  children?: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [departments, setDepartments] = React.useState<Department[]>([])
  const [sections, setSections] = React.useState<Section[]>([])
  const [designations, setDesignations] = React.useState<Designation[]>([])
  const [lines, setLines] = React.useState<Line[]>([])
  const count = orgFilterCount(value)

  React.useEffect(() => {
    setDepartments([])
    if (!companyNumericId) return
    organogramService.getDepartments({ companyId: companyNumericId }).then(setDepartments).catch(() => setDepartments([]))
  }, [companyNumericId])

  React.useEffect(() => {
    setSections([])
    if (value.departmentId === "") return
    organogramService.getSections({ departmentId: value.departmentId }).then(setSections).catch(() => setSections([]))
  }, [value.departmentId])

  React.useEffect(() => {
    setDesignations([])
    setLines([])
    if (value.sectionId === "") return
    organogramService.getDesignations({ sectionId: value.sectionId }).then(setDesignations).catch(() => setDesignations([]))
    organogramService.getLines({ sectionId: value.sectionId }).then(setLines).catch(() => setLines([]))
  }, [value.sectionId])

  const num = (v: string) => (v ? Number(v) : "") as number | ""

  return (
    <div className="rounded-lg border bg-muted/10">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium"
        aria-expanded={open}
      >
        <IconAdjustmentsHorizontal className="size-4 text-muted-foreground" />
        Advanced filters
        {count > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">{count}</span>}
        <IconChevronDown className={cn("ml-auto size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-3 border-t p-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Department</Label>
            <NativeSelect
              value={value.departmentId === "" ? "" : String(value.departmentId)}
              onChange={(e) => onChange({ ...value, departmentId: num(e.target.value), sectionId: "", designationId: "", lineId: "" })}
              disabled={!companyNumericId}
            >
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Section</Label>
            <NativeSelect
              value={value.sectionId === "" ? "" : String(value.sectionId)}
              onChange={(e) => onChange({ ...value, sectionId: num(e.target.value), designationId: "", lineId: "" })}
              disabled={value.departmentId === ""}
            >
              <option value="">All sections</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Designation</Label>
            <NativeSelect
              value={value.designationId === "" ? "" : String(value.designationId)}
              onChange={(e) => onChange({ ...value, designationId: num(e.target.value) })}
              disabled={value.sectionId === ""}
            >
              <option value="">All designations</option>
              {designations.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Line</Label>
            <NativeSelect
              value={value.lineId === "" ? "" : String(value.lineId)}
              onChange={(e) => onChange({ ...value, lineId: num(e.target.value) })}
              disabled={value.sectionId === ""}
            >
              <option value="">All lines</option>
              {lines.map((l) => <option key={l.id} value={l.id}>{l.nameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs text-muted-foreground">Employee</Label>
            <div className="relative">
              <IconSearch className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input value={value.search} onChange={(e) => onChange({ ...value, search: e.target.value })} placeholder="Employee ID or name" className="pl-8" />
            </div>
          </div>
          {children}
          <div className="flex items-end sm:col-span-2 lg:col-span-4">
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(emptyOrgFilter())} disabled={count === 0}>
              <IconX className="size-4" /> Clear advanced filters
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function StatTile({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "amber" | "emerald" | "rose" | "sky" | "violet" }) {
  const toneClass = {
    amber: "border-l-amber-500",
    emerald: "border-l-emerald-500",
    rose: "border-l-rose-500",
    sky: "border-l-sky-500",
    violet: "border-l-violet-500",
  }[tone ?? "sky"]
  return (
    <div className={cn("rounded-lg border border-l-4 bg-card px-3 py-2.5", toneClass)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  )
}

/** Asks for the reason before rejecting. */
export function RejectDialog({
  open,
  count,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean
  count: number
  busy?: boolean
  onCancel: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = React.useState("")
  React.useEffect(() => {
    if (open) setReason("")
  }, [open])
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reject {count} record(s)</DialogTitle>
          <DialogDescription>The reason is saved with each record.</DialogDescription>
        </DialogHeader>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} placeholder="Reason for rejecting" />
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="destructive" onClick={() => onConfirm(reason.trim())} disabled={busy || !reason.trim()}>Reject</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Shared selection state for a table of rows. */
export function useSelection(ids: string[]) {
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const key = ids.join(",")
  React.useEffect(() => {
    // Drop selections that are no longer listed.
    setSelected((prev) => new Set([...prev].filter((id) => ids.includes(id))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const all = ids.length > 0 && ids.every((id) => selected.has(id))
  const toggleAll = (on: boolean) => setSelected(on ? new Set(ids) : new Set())
  return { selected, toggle, all, toggleAll, clear: () => setSelected(new Set()) }
}
