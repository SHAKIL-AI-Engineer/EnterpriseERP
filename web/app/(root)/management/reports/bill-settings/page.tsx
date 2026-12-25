"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"
import { IconEdit, IconInfoCircle, IconLoader2 } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { money, StatTile, usePayrollCompanies } from "@/components/payroll/payroll-entry-kit"
import { PayrollPageHeader } from "@/components/payroll/payroll-page-header"
import { useAuth } from "@/components/providers/auth-provider"
import { getHttpErrorMessage } from "@/lib/api-response"
import { billSettingsService, type BillSettingsDto } from "@/lib/services/bill"
import { payrollService } from "@/lib/services/payroll"
import type { BillPayMode, CompanyBillRatesDto, CompanyPayrollPolicySummaryDto } from "@/lib/services/payroll-types"

/** What the bill sheets pay when a company has no payroll policy (BillRateCard.Defaults in AttendanceService). */
const NO_POLICY_RATES: CompanyBillRatesDto = {
  nightRate: 100, holidayRate: 150, nightPayMode: "Daily", holidayPayMode: "Daily", designations: [],
}

const paid = (mode: BillPayMode) => (mode === "Salary" ? "Added to salary" : "Paid daily from the bill sheet")

interface Loaded {
  companyGuid: string
  policy: CompanyPayrollPolicySummaryDto | null
  error?: string
}

/** The out time that earns a night bill. Mounted per company (key), so the draft never carries over. */
function NightCutoffCard({ companyGuid, canEdit }: { companyGuid: string; canEdit: boolean }) {
  const [saved, setSaved] = React.useState<BillSettingsDto | null>(null)
  const [draft, setDraft] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    let stale = false
    billSettingsService
      .get(companyGuid)
      .then((s) => {
        if (stale) return
        setSaved(s)
        setDraft(s.nightBillCutoff)
      })
      .catch((err) => !stale && setError(getHttpErrorMessage(err, "Couldn't load the night bill cut-off")))
    return () => {
      stale = true
    }
  }, [companyGuid])

  const valid = draft >= "12:00" && draft <= "23:59"
  const dirty = saved !== null && draft !== saved.nightBillCutoff

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!valid || !dirty) return
    setSaving(true)
    try {
      const next = await billSettingsService.update(companyGuid, draft)
      setSaved(next)
      setDraft(next.nightBillCutoff)
      toast.success(`Night bill cut-off set to ${next.nightBillCutoff}`)
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the cut-off"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mx-6 space-y-3 rounded-xl border p-4">
      <div>
        <h2 className="text-sm font-medium">Night bill cut-off</h2>
        <p className="text-xs text-muted-foreground">
          An employee who is present and leaves at this time or later, including after midnight, gets a night bill.
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
      ) : !saved ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : canEdit ? (
        <form onSubmit={save} className="space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="night-cutoff" className="text-xs text-muted-foreground">Out time</Label>
              <Input id="night-cutoff" type="time" min="12:00" max="23:59" value={draft} onChange={(e) => setDraft(e.target.value)}
                aria-invalid={!valid} aria-describedby="night-cutoff-help" className="w-36" />
            </div>
            <Button type="submit" disabled={!dirty || !valid || saving}>
              {saving && <IconLoader2 className="size-4 animate-spin" />} Save
            </Button>
            {dirty && !saving && <Button type="button" variant="ghost" onClick={() => setDraft(saved.nightBillCutoff)}>Reset</Button>}
          </div>
          <p id="night-cutoff-help" className={valid ? "text-xs text-muted-foreground" : "text-xs text-rose-600 dark:text-rose-400"}>
            {valid
              ? "Applies to night bill sheets processed after you save. To update bills already created, process that sheet again."
              : "Enter a time from 12:00 PM to 11:59 PM."}
          </p>
        </form>
      ) : (
        <p className="text-lg font-semibold tabular-nums">{saved.nightBillCutoff}</p>
      )}
      {saved && (
        <p className="text-[11px] text-muted-foreground">
          {saved.updatedAt
            ? `Last changed ${new Date(saved.updatedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}${saved.updatedBy ? ` by ${saved.updatedBy}` : ""}`
            : "Using the default. No cut-off has been saved for this company."}
        </p>
      )}
    </section>
  )
}

/**
 * The rates bill sheets really use. They belong to the company's payroll policy, which other companies may share,
 * so they are shown here and edited on Payroll Policies.
 */
export default function BillSettingsPage() {
  const { companies, companyId, setCompanyId, companyGuid } = usePayrollCompanies()
  const { user } = useAuth()
  const canEdit = user?.roles?.includes("SuperAdmin") ?? false
  const [loaded, setLoaded] = React.useState<Loaded | null>(null)

  React.useEffect(() => {
    if (!companyGuid) return
    let stale = false
    payrollService
      .getCompanyPayrollPolicy(companyGuid)
      .then((policy) => !stale && setLoaded({ companyGuid, policy }))
      .catch((err) => !stale && setLoaded({ companyGuid, policy: null, error: getHttpErrorMessage(err, "Couldn't load the bill rates") }))
    return () => {
      stale = true
    }
  }, [companyGuid])

  const current = loaded?.companyGuid === companyGuid ? loaded : null
  const policy = current?.policy ?? null
  // A policy without billRates means the backend is older than this page: don't show made-up rates.
  const rates = !current || current.error ? null : policy ? policy.billRates ?? null : NO_POLICY_RATES
  const error = current?.error ?? (current && !rates ? "The backend didn't return bill rates. Restart it to load the latest version." : null)

  return (
    <div className="flex flex-col gap-5 py-6">
      <PayrollPageHeader
        title="Bill Settings"
        description="The rates and rules used for night, holiday, tiffin and iftar bill sheets."
        actions={
          canEdit ? (
            <Button asChild>
              <Link href="/administrator/payroll-policies"><IconEdit className="size-4" /> Edit in Payroll Policies</Link>
            </Button>
          ) : undefined
        }
      />

      <div className="mx-6 grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="bill-company" className="text-xs text-muted-foreground">Company</Label>
          <NativeSelect id="bill-company" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.companyNameEn}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1 text-sm">
          <div className="text-xs text-muted-foreground">Payroll policy</div>
          <div className="pt-1.5 font-medium">
            {!current ? "—" : policy ? `${policy.policyName} (${policy.policyCode}, version ${policy.version})` : current.error ? "—" : "No policy assigned: built-in rates apply"}
          </div>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mx-6 rounded-md border border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm">{error}</p>
      ) : !rates ? (
        <p className="mx-6 flex items-center gap-2 text-sm text-muted-foreground"><IconLoader2 className="size-4 animate-spin" /> Loading…</p>
      ) : (
        <>
          <div className="mx-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile tone="violet" label="Night bill, per night" value={money(rates.nightRate)} hint={paid(rates.nightPayMode)} />
            <StatTile tone="rose" label="Holiday bill, per day" value={money(rates.holidayRate)} hint={paid(rates.holidayPayMode)} />
            <StatTile tone="amber" label="Tiffin bill, per day" value={money(30)} hint="Same for every company" />
            <StatTile tone="emerald" label="Iftar bill, per day" value={money(50)} hint="Same for every company" />
          </div>

          <div className="mx-6 overflow-auto rounded-xl border">
            <table className="w-full text-sm">
              <caption className="border-b px-3 py-2 text-left text-sm font-medium">Rates by designation</caption>
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-3 py-2 text-left font-medium">Designation</th>
                  <th className="px-3 py-2 text-right font-medium">Night bill</th>
                  <th className="px-3 py-2 text-right font-medium">Holiday bill</th>
                </tr>
              </thead>
              <tbody>
                {rates.designations.length === 0 && (
                  <tr><td colSpan={3} className="px-3 py-8 text-center text-muted-foreground">Every designation uses the default rates above.</td></tr>
                )}
                {rates.designations.map((d) => (
                  <tr key={d.designation} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium">{d.designation}</td>
                    {[[d.nightRate, rates.nightRate], [d.holidayRate, rates.holidayRate]].map(([own, fallback], i) => (
                      <td key={i} className="px-3 py-2 text-right tabular-nums">
                        {own != null ? money(own) : <span className="text-muted-foreground">{money(fallback)} (default)</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {companyGuid && <NightCutoffCard key={companyGuid} companyGuid={companyGuid} canEdit={canEdit} />}

      <p className="mx-6 flex items-start gap-2 rounded-md border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-muted-foreground">
        <IconInfoCircle className="mt-0.5 size-4 shrink-0 text-sky-600" />
        <span>
          Night and holiday rates are set on Payroll Policies, in the Attendance Bonus tab. Only a Super Admin can change rates or the cut-off.
        </span>
      </p>
    </div>
  )
}
