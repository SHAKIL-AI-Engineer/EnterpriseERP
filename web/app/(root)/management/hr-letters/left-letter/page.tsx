"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconMailForward, IconPrinter, IconUserOff } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NativeSelect } from "@/components/ui/native-select"
import { defaultKitQuery, KitFilter, useKitData, useLetterheadCompany } from "@/components/hr-kit/kit-data"
import { KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { EmployeeCell, fmtDate, KitHeader, KitPage, Pill, SampleBadge, StatCards } from "@/components/hr-kit/kit-ui"
import { b, BnBlock, bnDate, En, LetterMeta } from "@/components/hr-kit/letter-parts"
import { A4Sheet, Letterhead, printElement, Signatures } from "@/components/hr-kit/print"
import { hrKitApi, type HrKitQuery, type LeftLetterRow } from "@/lib/services/hr-kit"

type Stage = LeftLetterRow["stage"]
type LetterKind = "first" | "second" | "final"

const STAGE_TONE: Record<Stage, "muted" | "amber" | "violet" | "red"> = {
  "Not sent": "muted",
  "1st letter": "amber",
  "2nd letter": "violet",
  "Final (left)": "red",
}

function nextLetter(stage: Stage): LetterKind {
  if (stage === "Not sent") return "first"
  if (stage === "1st letter") return "second"
  return "final"
}

export default function LeftLetterReportPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("date"))
  const [view, setView] = React.useState<"all" | Stage>("all")
  const { data, loading, setData } = useKitData(() => hrKitApi.getLeftLetters(query), JSON.stringify(query), [] as LeftLetterRow[])
  const [open, setOpen] = React.useState<LeftLetterRow | null>(null)
  const [kind, setKind] = React.useState<LetterKind>("first")
  const company = useLetterheadCompany(query.companyId)
  const sheetRef = React.useRef<HTMLDivElement>(null)

  const counts = React.useMemo(() => {
    const c: Record<string, number> = { all: data.length }
    for (const r of data) c[r.stage] = (c[r.stage] ?? 0) + 1
    return c
  }, [data])

  const rows =
    view === "all"
      ? data
      : view === "1st letter"
        ? data.filter((r) => r.stage === "1st letter" || r.stage === "2nd letter")
        : data.filter((r) => r.stage === view)

  const openLetter = (row: LeftLetterRow) => {
    setKind(nextLetter(row.stage))
    setOpen(row)
  }

  const markSent = async () => {
    if (!open) return
    let today: string
    try {
      today = await hrKitApi.issueLeftLetter(open, kind, query.companyId)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
      return
    }
    const patch: Partial<LeftLetterRow> =
      kind === "first"
        ? { firstLetter: today, stage: "1st letter" }
        : kind === "second"
          ? { secondLetter: today, stage: "2nd letter" }
          : { thirdLetter: today, stage: "Final (left)" }
    setData((list) => list.map((r) => (r.id === open.id ? { ...r, ...patch } : r)))
    printElement(sheetRef.current, `Left letter - ${open.employee.employeeId}`)
  }

  const columns: KitColumn<LeftLetterRow>[] = [
    { key: "sl", header: "#", cell: (_, i) => i + 1, className: "w-10" },
    {
      key: "emp",
      header: "Employee",
      cell: (r) => <EmployeeCell name={r.employee.nameEn} id={r.employee.employeeId} sub={r.employee.designation} />,
      value: (r) => `${r.employee.employeeId} ${r.employee.nameEn}`,
      exportHeader: "Employee",
    },
    { key: "dept", header: "Department", cell: (r) => r.employee.department, value: (r) => r.employee.department, className: "hidden md:table-cell" },
    { key: "last", header: "Last present", cell: (r) => fmtDate(r.lastPresentDate), value: (r) => r.lastPresentDate },
    { key: "abs", header: "Absent days", align: "right", cell: (r) => r.absentDays, value: (r) => r.absentDays },
    { key: "l1", header: "1st letter", cell: (r) => fmtDate(r.firstLetter), value: (r) => r.firstLetter ?? "", className: "hidden lg:table-cell" },
    { key: "l2", header: "2nd letter", cell: (r) => fmtDate(r.secondLetter), value: (r) => r.secondLetter ?? "", className: "hidden lg:table-cell" },
    { key: "l3", header: "Final", cell: (r) => fmtDate(r.thirdLetter), value: (r) => r.thirdLetter ?? "", className: "hidden lg:table-cell" },
    { key: "stage", header: "Stage", cell: (r) => <Pill tone={STAGE_TONE[r.stage]}>{r.stage}</Pill>, value: (r) => r.stage },
    {
      key: "act",
      header: "",
      align: "right",
      cell: (r) => (
        <Button variant="outline" size="sm" onClick={() => openLetter(r)}>
          <IconMailForward className="size-4" />
          Letter
        </Button>
      ),
    },
  ]

  return (
    <KitPage>
      <KitHeader
        icon={IconUserOff}
        title="Left Letter Report"
        description="Employees absent without leave and the §27(3A) letters sent to them."
        badge={<SampleBadge />}
      />
      <KitFilter mode="date" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        active={view}
        onSelect={(k) => setView(k as typeof view)}
        items={[
          { key: "all", label: "All absentees", value: counts.all ?? 0 },
          { key: "Not sent", label: "No letter yet", value: counts["Not sent"] ?? 0, tone: "amber" },
          { key: "1st letter", label: "1st / 2nd letter sent", value: (counts["1st letter"] ?? 0) + (counts["2nd letter"] ?? 0), tone: "violet" },
          { key: "Final (left)", label: "Declared left", value: counts["Final (left)"] ?? 0, tone: "red" },
        ]}
      />
      <KitTable
        title="Absent employees"
        icon={IconUserOff}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        exportName="left-letter-report"
        printTitle="Left Letter Report"
      />

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Absence letter</DialogTitle>
            <DialogDescription>{open ? `${open.employee.nameEn} · ${open.employee.employeeId}` : ""}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as LetterKind)} className="h-9 sm:w-60">
              <option value="first">1st letter (explain within 10 days)</option>
              <option value="second">2nd letter (7 more days)</option>
              <option value="final">Final letter (deemed resigned)</option>
            </NativeSelect>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => printElement(sheetRef.current, "Absence letter")}>
                <IconPrinter className="size-4" />
                Print only
              </Button>
              <Button size="sm" onClick={markSent}>
                <IconMailForward className="size-4" />
                Print &amp; mark sent
              </Button>
            </div>
          </div>
          {open && (
            <A4Sheet ref={sheetRef}>
              <Letterhead company={company} title={<span className="font-sutonny">{b(kind === "final" ? "চাকুরী হতে অব্যাহতি প্রসঙ্গে" : "কর্মস্থলে অনুপস্থিতি প্রসঙ্গে")}</span>} />
              <BnBlock className="space-y-4">
                <LetterMeta left={<>{b("রেজিস্টার্ড ডাকযোগে")}</>} right={<>{b("তারিখঃ ")}{bnDate(format(new Date(), "yyyy-MM-dd"))}</>} />
                <p>
                  {b("নামঃ ")}{open.employee.nameBn}<br />
                  {b("আইডি নংঃ ")}<En>{open.employee.employeeId}</En>{b(", পদবীঃ ")}{open.employee.designationBn}<br />
                  {b("পিতার নামঃ ")}{open.employee.fatherNameBn}<br />
                  {b("স্থায়ী ঠিকানাঃ ")}{open.employee.addressBn}
                </p>
                {kind === "first" && (
                  <p>
                    {b("আপনি গত ")}{bnDate(open.lastPresentDate)}{b(" তারিখ হতে কর্তৃপক্ষের বিনা অনুমতিতে কর্মস্থলে অনুপস্থিত আছেন। বাংলাদেশ শ্রম আইন, ২০০৬ এর ধারা ২৭(৩ক) অনুযায়ী এই পত্র প্রাপ্তির ১০ (দশ) দিনের মধ্যে অনুপস্থিতির কারণ লিখিতভাবে ব্যাখ্যা করে কাজে যোগদানের জন্য নির্দেশ দেওয়া হলো।")}
                  </p>
                )}
                {kind === "second" && (
                  <p>
                    {b("গত ")}{bnDate(open.firstLetter)}{b(" তারিখে প্রেরিত পত্রের কোন জবাব আপনি দেননি এবং কাজে যোগদানও করেননি। তাই আত্মপক্ষ সমর্থনের জন্য আপনাকে আরও ০৭ (সাত) দিন সময় দেওয়া হলো। এই সময়ের মধ্যে কাজে যোগদান না করলে আইন অনুযায়ী ব্যবস্থা গ্রহণ করা হবে।")}
                  </p>
                )}
                {kind === "final" && (
                  <p>
                    {b("আপনাকে ")}{bnDate(open.firstLetter)}{b(" ও ")}{bnDate(open.secondLetter)}{b(" তারিখে পত্র প্রেরণ করা সত্ত্বেও আপনি কাজে যোগদান করেননি বা কোন জবাব দেননি। সুতরাং বাংলাদেশ শ্রম আইন, ২০০৬ এর ধারা ২৭(৩ক) অনুযায়ী অনুপস্থিতির তারিখ ")}{bnDate(open.lastPresentDate)}{b(" হতে আপনি চাকুরী হতে ইস্তফা দিয়েছেন বলে গণ্য করা হলো। আপনার আইনানুগ পাওনাদি যেকোন কর্মদিবসে হিসাব বিভাগ হতে গ্রহণের জন্য অনুরোধ করা হলো।")}
                  </p>
                )}
                <Signatures labels={[b("মানব সম্পদ বিভাগ"), b("কর্তৃপক্ষের স্বাক্ষর")]} />
              </BnBlock>
            </A4Sheet>
          )}
        </DialogContent>
      </Dialog>
    </KitPage>
  )
}
