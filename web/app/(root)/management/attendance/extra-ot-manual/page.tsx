"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconClockPlus, IconDeviceFloppy, IconTrash } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { CompanySelect, EmployeePicker, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { DateField, fmtDate, FormRow, KitHeader, KitPage, SampleBadge, Section, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type ExtraOtEntry, type KitEmployee } from "@/lib/services/hr-kit"

const REASONS = ["Shipment urgency", "Re-work", "Sample making", "Machine breakdown recovery", "Other"]

export default function ExtraOtManualPage() {
  const [companyId, setCompanyId] = React.useState("")
  const [employee, setEmployee] = React.useState<KitEmployee | null>(null)
  const [date, setDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [hours, setHours] = React.useState("2")
  const [reason, setReason] = React.useState(REASONS[0])
  const [note, setNote] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const { data, loading, setData } = useKitData(() => hrKitApi.getExtraOtEntries(companyId || undefined), `extra-ot|${companyId}`, [] as ExtraOtEntry[])

  const save = async () => {
    if (!employee) return toast.error("Select an employee")
    const h = Number(hours)
    if (!h || h <= 0 || h > 12) return toast.error("Hours must be between 0.5 and 12")
    if (data.some((r) => r.employee.entityId === employee.entityId && r.date === date)) {
      return toast.error("Extra OT for this employee and date already exists")
    }
    setSaving(true)
    try {
      const saved = await hrKitApi.createExtraOt({
        employee,
        date,
        hours: h,
        reason: reason === "Other" ? note.trim() || "Other" : reason,
        companyId: companyId || undefined,
      })
      setData((list) => [saved, ...list])
      setNote("")
      toast.success(`Saved ${h} h extra OT for ${employee.nameEn}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
    } finally {
      setSaving(false)
    }
  }

  const remove = async (row: ExtraOtEntry) => {
    try {
      await hrKitApi.deleteExtraOt(row.id, companyId || undefined)
      setData((list) => list.filter((r) => r.id !== row.id))
      toast.success("Entry removed")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
    }
  }

  const columns: KitColumn<ExtraOtEntry>[] = [
    ...employeeColumns<ExtraOtEntry>((r) => r.employee),
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "h", header: "Hours", align: "right", cell: (r) => r.hours, value: (r) => r.hours, total: (l) => sumBy(l, (r) => r.hours) },
    { key: "reason", header: "Reason", cell: (r) => r.reason, value: (r) => r.reason, className: "hidden md:table-cell" },
    { key: "by", header: "Entered by", cell: (r) => r.approvedBy, value: (r) => r.approvedBy, className: "hidden lg:table-cell" },
    {
      key: "act",
      header: "",
      align: "right",
      cell: (r) => (
        <Button variant="ghost" size="icon" className="size-8" onClick={() => remove(r)} aria-label="Delete entry">
          <IconTrash className="size-4" />
        </Button>
      ),
    },
  ]

  return (
    <KitPage>
      <KitHeader icon={IconClockPlus} title="Extra OT Manual" description="Add overtime hours that were not captured by the punch machine." badge={<SampleBadge />} />
      <StatCards
        loading={loading}
        items={[
          { key: "n", label: "Entries", value: data.length },
          { key: "h", label: "Extra OT hours", value: sumBy(data, (r) => r.hours), tone: "blue" },
          { key: "e", label: "Employees", value: new Set(data.map((r) => r.employee.entityId)).size },
        ]}
      />
      <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Section title="New entry" bodyClassName="flex flex-col gap-3">
          <FormRow label="Company">
            <CompanySelect value={companyId} onChange={setCompanyId} />
          </FormRow>
          <FormRow label="Employee">
            <EmployeePicker value={employee} onChange={setEmployee} companyId={companyId} />
          </FormRow>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Date">
              <DateField value={date} onChange={setDate} />
            </FormRow>
            <FormRow label="Hours">
              <Input type="number" min={0.5} max={12} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} className="h-9" />
            </FormRow>
          </div>
          <FormRow label="Reason">
            <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-full">
              {REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </NativeSelect>
          </FormRow>
          {reason === "Other" && (
            <FormRow label="Details">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
            </FormRow>
          )}
          <Button onClick={save} disabled={saving || !employee}>
            <IconDeviceFloppy className="size-4" />
            {saving ? "Saving…" : "Save extra OT"}
          </Button>
        </Section>
        <KitTable
          title="Recent entries"
          icon={IconClockPlus}
          rows={data}
          columns={columns}
          getRowId={(r) => r.id}
          loading={loading}
          exportName="extra-ot-manual"
          emptyTitle="No extra OT yet"
          emptyHint="Entries you save appear here."
        />
      </div>
    </KitPage>
  )
}
