"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { format } from "date-fns"
import { IconAlertTriangle, IconArrowLeft, IconArrowsExchange, IconCircleCheck, IconInfoCircle, IconLoader2, IconX } from "@tabler/icons-react"
import { toast } from "sonner"
import { EmployeeIdMultiSelect } from "@/components/hr/employee-id-multi-select"
import { HrPageHeader } from "@/components/hr/hr-page-header"
import { HrPageShell } from "@/components/hr/hr-page-shell"
import { PlacementChanges } from "@/components/hr/placement-changes"
import { usePayrollCompanies } from "@/components/payroll/payroll-entry-kit"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { getHttpErrorMessage } from "@/lib/api-response"
import { organogramService, type Department, type Designation, type Grade, type Line, type Section } from "@/lib/services/organogram"
import { placementChanges, transferService, type Placement, type TransferPlan, type TransferRequest } from "@/lib/services/transfer"

const LIST = "/management/human-resource/migration-transfer"
const MAX_EMPLOYEES = 200
const MAX_REASON = 512
const KEEP = "__keep"
const NO_LINE = "__none"

interface Target {
  departmentId: string
  sectionId: string
  designationId: string
  gradeId: string
  /** null keeps the line, "" clears it. */
  line: string | null
  supervisorCode: string
}
const KEEP_ALL: Target = { departmentId: "", sectionId: "", designationId: "", gradeId: "", line: null, supervisorCode: "" }

/** Loads a list that depends on a key; empty while there is no key. */
function useList<T>(key: string | undefined, load: (key: string) => Promise<T[]>): T[] {
  const [state, setState] = React.useState<{ key: string; items: T[] } | null>(null)
  const loader = React.useRef(load)
  React.useEffect(() => {
    if (!key) return
    let stale = false
    loader.current(key).then((items) => !stale && setState({ key, items })).catch(() => !stale && setState({ key, items: [] }))
    return () => {
      stale = true
    }
  }, [key])
  return state && state.key === key ? state.items : []
}

export default function NewTransferPage() {
  const router = useRouter()
  const params = useSearchParams()
  const { companies, companyId, setCompanyId, companyGuid } = usePayrollCompanies()
  const [codes, setCodes] = React.useState<string[]>(() => {
    const code = params.get("employee")?.trim()
    return code ? [code] : []
  })
  const [target, setTarget] = React.useState<Target>(KEEP_ALL)
  const [date, setDate] = React.useState<Date | undefined>(() => new Date())
  const [reason, setReason] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [preview, setPreview] = React.useState<{ key: string; plans: TransferPlan[]; error?: string } | null>(null)

  // Opened from an employee: use that employee's company, not the one in the header.
  const linkedCompany = params.get("companyId")
  React.useEffect(() => {
    if (linkedCompany && companies.some((c) => String(c.id) === linkedCompany)) setCompanyId(linkedCompany)
  }, [linkedCompany, companies, setCompanyId])

  const request = React.useMemo<TransferRequest | null>(() => {
    if (!companyGuid || codes.length === 0 || !date) return null
    return {
      companyId: companyGuid,
      employeeCodes: codes,
      effectiveDate: format(date, "yyyy-MM-dd"),
      sectionId: target.sectionId || undefined,
      designationId: target.designationId || undefined,
      gradeId: target.gradeId || undefined,
      workLocation: target.line ?? undefined,
      supervisorCode: target.supervisorCode || undefined,
    }
  }, [companyGuid, codes, date, target])
  const requestKey = request ? JSON.stringify(request) : ""

  React.useEffect(() => {
    if (!requestKey) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      transferService
        .preview(JSON.parse(requestKey) as TransferRequest, controller.signal)
        .then((plans) => setPreview({ key: requestKey, plans }))
        .catch((err) => {
          if (!controller.signal.aborted) setPreview({ key: requestKey, plans: [], error: getHttpErrorMessage(err, "Couldn't check this transfer") })
        })
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [requestKey])

  // Keep the last result on screen while a newer one loads, but only save against an up-to-date one.
  const upToDate = !!request && preview?.key === requestKey
  const plans = request && preview ? preview.plans.filter((p) => codes.some((c) => c.toLowerCase() === p.employeeCode.toLowerCase())) : []
  const changing = !!(target.sectionId || target.designationId || target.gradeId || target.line !== null || target.supervisorCode)
  const blocked = changing ? plans.filter((p) => p.error) : plans.filter((p) => !p.employeeEntityId)
  const incompleteSection = !!target.departmentId && !target.sectionId

  // Designations and lines belong to a section: the new one, or the one every chosen employee is in now.
  const currentSections = new Set(plans.map((p) => p.from?.sectionId).filter(Boolean) as string[])
  const sectionForLists = target.departmentId ? target.sectionId : currentSections.size === 1 ? [...currentSections][0] : ""

  const departments = useList<Department>(companyId, (id) => organogramService.getDepartments({ companyId: Number(id) }))
  const sections = useList<Section>(target.departmentId, (id) => organogramService.getSections({ departmentId: id }))
  const designations = useList<Designation>(sectionForLists, (id) => organogramService.getDesignations({ sectionId: id }))
  const lines = useList<Line>(sectionForLists, (id) => organogramService.getLines({ sectionId: id }))
  const grades = useList<Grade>("all", () => organogramService.getGrades())

  const problem =
    codes.length === 0 ? "Choose at least one employee."
    : codes.length > MAX_EMPLOYEES ? `Move at most ${MAX_EMPLOYEES} employees at a time.`
    : incompleteSection ? "Choose the new section."
    : !changing ? "Choose what should change."
    : !date ? "Choose the effective date."
    : preview?.error && upToDate ? preview.error
    : blocked.length > 0 ? `${blocked.length} ${blocked.length === 1 ? "employee" : "employees"} can't be moved. See the preview.`
    : !reason.trim() ? "Enter the reason."
    : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!request || problem || !upToDate || saving) return
    setSaving(true)
    try {
      const saved = await transferService.transfer({ ...request, reason: reason.trim() })
      toast.success(saved.length === 1 ? `${saved[0].fullName} was moved` : `${saved.length} employees were moved`)
      router.push(LIST)
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the transfer"))
      setSaving(false)
    }
  }

  const remove = (list: TransferPlan[]) => {
    const gone = new Set(list.map((p) => p.employeeCode.toLowerCase()))
    setCodes((c) => c.filter((x) => !gone.has(x.toLowerCase())))
  }

  const setCompany = (id: string) => {
    setCompanyId(id)
    setCodes([])
    setTarget(KEEP_ALL)
  }

  const listHint = target.departmentId ? "Choose a section first" : codes.length === 0 ? "Choose employees first" : "Employees are in different sections"

  return (
    <HrPageShell>
      <HrPageHeader
        icon={<IconArrowsExchange className="size-6" />}
        title="New Transfer"
        description="Move one or more employees. Anything you don't change stays as it is."
        actions={<Button asChild variant="outline"><Link href={LIST}><IconArrowLeft className="size-4" /> Back to transfers</Link></Button>}
      />

      <form onSubmit={submit} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel title="Who is moving">
            <Field id="nt-company" label="Company">
              <NativeSelect id="nt-company" value={companyId} onChange={(e) => setCompany(e.target.value)}>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.companyNameEn}</option>)}
              </NativeSelect>
            </Field>
            <Field id="nt-employees" label="Employees" hint={`Search by ID or name, or paste a list of IDs. Up to ${MAX_EMPLOYEES} at a time.`}>
              <EmployeeIdMultiSelect id="nt-employees" value={codes} onChange={setCodes} companyId={companyId ? Number(companyId) : undefined} status="Active" placeholder="Employee ID or name" />
            </Field>
          </Panel>

          <Panel title="New placement">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="nt-department" label="Department">
                <NativeSelect id="nt-department" value={target.departmentId} onChange={(e) => setTarget((t) => ({ ...t, departmentId: e.target.value, sectionId: "", designationId: "", line: null }))}>
                  <option value="">Keep current</option>
                  {departments.map((d) => <option key={d.entityId} value={d.entityId}>{d.nameEn}</option>)}
                </NativeSelect>
              </Field>
              <Field id="nt-section" label={target.departmentId ? "Section (required)" : "Section"}>
                <NativeSelect id="nt-section" value={target.sectionId} disabled={!target.departmentId} aria-invalid={incompleteSection} onChange={(e) => setTarget((t) => ({ ...t, sectionId: e.target.value, designationId: "", line: null }))}>
                  <option value="">{target.departmentId ? "Choose a section" : "Keep current"}</option>
                  {sections.map((s) => <option key={s.entityId} value={s.entityId}>{s.nameEn}</option>)}
                </NativeSelect>
              </Field>
              <Field id="nt-designation" label="Designation" hint={!sectionForLists ? listHint : undefined}>
                <NativeSelect id="nt-designation" value={target.designationId} disabled={!sectionForLists} onChange={(e) => setTarget((t) => ({ ...t, designationId: e.target.value }))}>
                  <option value="">Keep current</option>
                  {designations.map((d) => <option key={d.entityId} value={d.entityId}>{d.nameEn}</option>)}
                </NativeSelect>
              </Field>
              <Field id="nt-line" label="Line" hint={!sectionForLists ? listHint : undefined}>
                <NativeSelect
                  id="nt-line"
                  value={target.line === null ? KEEP : target.line === "" ? NO_LINE : target.line}
                  disabled={!sectionForLists}
                  onChange={(e) => setTarget((t) => ({ ...t, line: e.target.value === KEEP ? null : e.target.value === NO_LINE ? "" : e.target.value }))}
                >
                  <option value={KEEP}>Keep current</option>
                  <option value={NO_LINE}>No line</option>
                  {lines.map((l) => <option key={l.entityId} value={l.nameEn}>{l.nameEn}</option>)}
                </NativeSelect>
              </Field>
              <Field id="nt-grade" label="Grade">
                <NativeSelect id="nt-grade" value={target.gradeId} onChange={(e) => setTarget((t) => ({ ...t, gradeId: e.target.value }))}>
                  <option value="">Keep current</option>
                  {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </NativeSelect>
              </Field>
              <Field id="nt-supervisor" label="Supervisor" hint="Leave empty to keep the current one.">
                <EmployeeIdMultiSelect
                  id="nt-supervisor"
                  value={target.supervisorCode ? [target.supervisorCode] : []}
                  onChange={(ids) => setTarget((t) => ({ ...t, supervisorCode: ids.at(-1) ?? "" }))}
                  companyId={companyId ? Number(companyId) : undefined}
                  status="Active"
                  placeholder="Employee ID or name"
                />
              </Field>
            </div>
          </Panel>

          <Panel title="When and why">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Effective date</Label>
              <DatePicker date={date} setDate={setDate} className="w-full sm:w-56" />
              <p className="text-xs text-muted-foreground">Today or earlier. The new placement applies as soon as you save.</p>
            </div>
            <Field id="nt-reason" label="Reason" hint={`${reason.length}/${MAX_REASON}`}>
              <Textarea id="nt-reason" rows={3} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: production need, promotion, employee request" />
            </Field>
          </Panel>
        </div>

        <section aria-label="Preview" className="rounded-xl border bg-card lg:sticky lg:top-4">
          <header className="flex items-center gap-2 border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Preview</h2>
            {plans.length > 0 && <span className="text-xs text-muted-foreground">{plans.length} {plans.length === 1 ? "employee" : "employees"}</span>}
            {request && !upToDate && <IconLoader2 className="ml-auto size-4 animate-spin text-muted-foreground" aria-label="Checking" />}
            {upToDate && blocked.length > 0 && codes.length > 1 && (
              <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => remove(blocked)}>
                Remove {blocked.length} that can&rsquo;t be moved
              </Button>
            )}
          </header>
          <div className="max-h-[55vh] divide-y overflow-y-auto" aria-live="polite">
            {!request ? (
              <p className="px-4 py-12 text-center text-sm text-muted-foreground">Choose employees to see their current placement and what will change.</p>
            ) : preview?.error && upToDate ? (
              <p role="alert" className="flex items-start gap-2 p-4 text-sm"><IconAlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />{preview.error}</p>
            ) : (
              plans.map((p) => <PlanRow key={p.employeeCode} plan={p} changing={changing} onRemove={() => remove([p])} />)
            )}
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <p className="text-xs text-muted-foreground">{problem ?? (upToDate ? "Ready to save." : "Checking…")}</p>
            <Button type="submit" disabled={!!problem || !upToDate || saving}>
              {saving && <IconLoader2 className="size-4 animate-spin" />}
              {codes.length > 1 ? `Move ${codes.length} employees` : "Save transfer"}
            </Button>
          </footer>
        </section>
      </form>
    </HrPageShell>
  )
}

function PlanRow({ plan, changing, onRemove }: { plan: TransferPlan; changing: boolean; onRemove: () => void }) {
  // Before anything is chosen, "nothing to change" is expected: just show where the employee is now.
  const error = changing || !plan.employeeEntityId ? plan.error : null
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex items-start gap-2">
        {error ? <IconAlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" aria-label="Can't be moved" />
          : changing ? <IconCircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Can be moved" /> : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{plan.fullName || plan.employeeCode}</p>
          <p className="text-xs tabular-nums text-muted-foreground">
            {plan.fullName ? plan.employeeCode : null}
            {plan.currentSince ? ` · in this placement since ${format(new Date(plan.currentSince), "dd MMM yyyy")}` : null}
          </p>
        </div>
        <Button type="button" size="icon" variant="ghost" className="size-7" onClick={onRemove} aria-label={`Remove ${plan.fullName || plan.employeeCode}`}><IconX className="size-4" /></Button>
      </div>
      {error ? <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p>
        : changing ? <PlacementChanges changes={placementChanges(plan.from, plan.to)} />
        : <CurrentPlacement placement={plan.from} />}
      {!error && plan.note && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"><IconInfoCircle className="mt-px size-3.5 shrink-0" />{plan.note}</p>
      )}
    </div>
  )
}

function CurrentPlacement({ placement }: { placement?: Placement | null }) {
  const rows: [string, string | null | undefined][] = [
    ["Department", placement?.departmentName],
    ["Section", placement?.sectionName],
    ["Designation", placement?.designationName],
    ["Grade", placement?.gradeName],
    ["Line", placement?.workLocation],
    ["Supervisor", placement?.supervisorName],
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd>{value || "None"}</dd>
        </div>
      ))}
    </dl>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
