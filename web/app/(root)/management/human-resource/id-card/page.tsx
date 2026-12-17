"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { addYears, format } from "date-fns"
import {
    IconCheck,
    IconDownload,
    IconId,
    IconLoader,
    IconPrinter,
    IconUsers,
    IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"
import api from "@/lib/api"
import { getImageUrl } from "@/lib/utils"
import { getActiveCompanyHeaderValue } from "@/lib/active-company-storage"
import { employeeService } from "@/lib/services/employee"
import { companyService } from "@/lib/services/company"
import type { HrEmployeeDetails } from "@/lib/services/hr-types"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { EmployeeIdMultiSelect } from "@/components/hr/employee-id-multi-select"
import { ID_CARD_DESIGNS, type IdCardDesign } from "@/components/hr/id-card/id-card-designs"
import {
    CARD_H_MM,
    CARD_W_MM,
    type IdCardCompany,
    type IdCardEmployee,
    type IdCardLang,
    type IdCardOptions,
} from "@/components/hr/id-card/id-card-types"
import { cn } from "@/lib/utils"

type Sides = "both" | "front" | "back"
type Layout = "12" | "6"
type Cell = { employee: IdCardEmployee; side: "front" | "back" } | null
type Sheet = { key: string; design: IdCardDesign; label: string; cells: Cell[]; page: number; layout: Layout }

/**
 * Page layouts on A4 (210 × 297 mm).
 * "12": 3 rows × 4 columns. Four full-size cards (4 × 54 mm) are wider than 210 mm, so cards are scaled to fit the width.
 * "6": 2 rows × 3 columns at the actual card size (54 × 85.6 mm).
 */
const LAYOUTS: Record<Layout, { rows: number; cols: number; gapMm: number; scale: number }> = {
    // Width: 6 mm margins and three 3 mm gaps leave 189 mm for four cards.
    "12": { rows: 3, cols: 4, gapMm: 3, scale: (210 - 2 * 6 - 3 * 3) / 4 / CARD_W_MM },
    "6": { rows: 2, cols: 3, gapMm: 5, scale: 1 },
}
const MAX_EMPLOYEES = 300

/** Shown in the design gallery before any employee is loaded. Never printed. */
const SAMPLE: IdCardEmployee = {
    key: "sample",
    employeeId: "EMP-0001",
    nameEn: "Sample Employee",
    designation: "Sewing Operator",
    department: "Production",
    section: "Sewing",
    joinDate: "2024-01-15",
    bloodGroup: "B+",
    phone: "01700000000",
}

// ---------------------------------------------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------------------------------------------

/** Loads an image with the user's session and returns a data URL, so printing and the PDF can draw it. */
async function toDataUrl(path?: string | null): Promise<string | undefined> {
    if (!path) return undefined
    if (path.startsWith("data:")) return path
    try {
        const res = await api.get<Blob>(getImageUrl(path), { responseType: "blob" })
        return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = reject
            reader.readAsDataURL(res.data)
        })
    } catch {
        return undefined
    }
}

async function toCardEmployee(d: HrEmployeeDetails): Promise<IdCardEmployee> {
    const present = d.addresses?.find((a) => a.addressType === "Present") ?? d.addresses?.[0]
    const emergency = d.emergencyContacts?.[0]
    const photoPath = d.documents?.find((doc) => doc.documentType === "Profile Image")?.fileUrl
    return {
        key: d.id,
        employeeId: d.employeeID,
        punchNumber: d.punchNumber,
        nameEn: d.fullName,
        nameBn: d.banglaName ?? undefined,
        designation: d.currentJobInfo?.designationName ?? undefined,
        department: d.currentJobInfo?.departmentName ?? undefined,
        section: d.currentJobInfo?.sectionName ?? undefined,
        joinDate: d.joinDate,
        dateOfBirth: d.dateOfBirth ?? undefined,
        bloodGroup: d.bloodGroup ?? undefined,
        phone: d.phone ?? undefined,
        nid: d.nationalId ?? undefined,
        emergencyName: emergency?.contactName,
        emergencyPhone: emergency?.phone,
        address: [present?.addressLine, present?.upazila, present?.district].filter(Boolean).join(", ") || undefined,
        photo: await toDataUrl(photoPath),
    }
}

/** Runs the tasks with at most `limit` in flight. */
async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>, onDone?: (n: number) => void) {
    const results: R[] = new Array(items.length)
    let next = 0
    let done = 0
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (next < items.length) {
                const i = next++
                results[i] = await task(items[i])
                onDone?.(++done)
            }
        }),
    )
    return results
}

// ---------------------------------------------------------------------------------------------------------------
// Sheets
//  "12" + front & back: each employee's front with its back directly below (rows 1–2 and 3–4), 6 employees a page.
//  "6"  + front & back: a front page, then its back page with mirrored columns for long-edge duplex printing.
//  Front only / back only: the page is filled with that side.
// ---------------------------------------------------------------------------------------------------------------

function buildSheets(designs: IdCardDesign[], employees: IdCardEmployee[], sides: Sides, layout: Layout): Sheet[] {
    const { rows, cols: COLS } = LAYOUTS[layout]
    const perPage = rows * COLS
    const sheets: Sheet[] = []
    let page = 0
    const push = (design: IdCardDesign, key: string, label: string, cells: Cell[]) =>
        sheets.push({ key, design, label, cells, page: ++page, layout })

    for (const design of designs) {
        if (sides !== "both") {
            for (let i = 0; i < employees.length; i += perPage) {
                const cells = Array.from({ length: perPage }, (_, k): Cell =>
                    employees[i + k] ? { employee: employees[i + k], side: sides } : null,
                )
                push(design, `${design.id}-${sides}-${i}`, sides === "front" ? "Front" : "Back", cells)
            }
            continue
        }

        if (layout === "12") {
            // 6 employees: two per row, each front with its back right beside it.
            for (let i = 0; i < employees.length; i += 6) {
                const cells: Cell[] = []
                for (let k = 0; k < 6; k++) {
                    const e = employees[i + k]
                    cells.push(e ? { employee: e, side: "front" } : null, e ? { employee: e, side: "back" } : null)
                }
                push(design, `${design.id}-pair-${i}`, "Front & back", cells)
            }
            continue
        }

        for (let i = 0; i < employees.length; i += perPage) {
            const chunk = Array.from({ length: perPage }, (_, k) => employees[i + k] ?? null)
            push(design, `${design.id}-${i}-f`, "Front", chunk.map((e): Cell => (e ? { employee: e, side: "front" } : null)))
            const mirrored = chunk.map((_, k) => chunk[Math.floor(k / COLS) * COLS + (COLS - 1 - (k % COLS))])
            push(design, `${design.id}-${i}-b`, "Back (mirrored)", mirrored.map((e): Cell => (e ? { employee: e, side: "back" } : null)))
        }
    }
    return sheets
}

function SheetView({
    sheet,
    company,
    options,
    lang,
    guides,
}: {
    sheet: Sheet
    company: IdCardCompany
    options: IdCardOptions
    lang: IdCardLang
    guides: boolean
}) {
    const { gapMm, scale, cols } = LAYOUTS[sheet.layout]
    const w = CARD_W_MM * scale
    const h = CARD_H_MM * scale
    return (
        <div className="idcard-sheet flex items-center justify-center bg-white" style={{ width: "210mm", height: "297mm" }} data-page={sheet.page}>
            <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, ${w}mm)`, gridAutoRows: `${h}mm`, gap: `${gapMm}mm` }}>
                {sheet.cells.map((cell, i) => {
                    const Side = cell?.side === "back" ? sheet.design.Back : sheet.design.Front
                    return (
                        <div
                            key={i}
                            className="relative overflow-hidden"
                            style={{
                                width: `${w}mm`,
                                height: `${h}mm`,
                                outline: guides && cell ? "0.15mm dashed #9ca3af" : undefined,
                                outlineOffset: "0.6mm",
                                borderRadius: "1mm",
                            }}
                        >
                            {cell && (
                                // Cards are designed at full size; smaller layouts scale them down as a whole.
                                <div className="absolute left-0 top-0" style={{ transform: scale === 1 ? undefined : `scale(${scale})`, transformOrigin: "top left" }}>
                                    <Side employee={cell.employee} company={company} options={options} lang={lang} />
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------------------------

export default function IdCardGeneratorPage() {
    const [ids, setIds] = React.useState<string[]>([])
    const [employees, setEmployees] = React.useState<IdCardEmployee[]>([])
    const [company, setCompany] = React.useState<IdCardCompany>({ nameEn: "Company" })
    const [loading, setLoading] = React.useState<{ done: number; total: number } | null>(null)
    const [designIds, setDesignIds] = React.useState<string[]>(["classic"])
    const [lang, setLang] = React.useState<IdCardLang>("en")
    const [sides, setSides] = React.useState<Sides>("both")
    const [layout, setLayout] = React.useState<Layout>("12")
    const [guides, setGuides] = React.useState(true)
    const [issueDate, setIssueDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
    const [validYears, setValidYears] = React.useState(2)
    const [pdfProgress, setPdfProgress] = React.useState<{ done: number; total: number } | null>(null)
    const [mounted, setMounted] = React.useState(false)
    const printRootRef = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => setMounted(true), [])

    // Company letterhead: name, address, logo and authorized signature.
    React.useEffect(() => {
        const companyId = getActiveCompanyHeaderValue(true)
        if (!companyId) return
        let cancelled = false
        void (async () => {
            try {
                const c = await companyService.getById(companyId)
                const [logo, signature] = await Promise.all([toDataUrl(c.logoPath), toDataUrl(c.authorizeSignaturePath)])
                if (cancelled) return
                setCompany({
                    nameEn: c.companyNameEn,
                    nameBn: c.companyNameBn || undefined,
                    addressEn: c.addressEn || undefined,
                    addressBn: c.addressBn || undefined,
                    phone: c.phoneNumber || undefined,
                    email: c.email || undefined,
                    website: c.website || undefined,
                    logo,
                    signature,
                })
            } catch {
                toast.error("Couldn't load the company details for the card.")
            }
        })()
        return () => {
            cancelled = true
        }
    }, [])

    const options: IdCardOptions = React.useMemo(() => {
        const issued = new Date(`${issueDate}T00:00:00`)
        return { issueDate: issued, validUntil: addYears(issued, validYears) }
    }, [issueDate, validYears])

    const designs = React.useMemo(() => ID_CARD_DESIGNS.filter((d) => designIds.includes(d.id)), [designIds])
    const sheets = React.useMemo(() => buildSheets(designs, employees, sides, layout), [designs, employees, sides, layout])
    const busy = loading !== null || pdfProgress !== null

    const loadEmployees = async () => {
        const wanted = ids.filter((id) => !employees.some((e) => e.employeeId.toUpperCase() === id.toUpperCase()))
        if (wanted.length === 0) {
            toast.info("Add employee IDs first.")
            return
        }
        if (employees.length + wanted.length > MAX_EMPLOYEES) {
            toast.error(`Generate at most ${MAX_EMPLOYEES} cards at a time.`)
            return
        }
        setLoading({ done: 0, total: wanted.length })
        const missing: string[] = []
        const loaded = await pool(
            wanted,
            6,
            async (id) => {
                try {
                    return await toCardEmployee(await employeeService.getEmployeeDetails(id))
                } catch {
                    missing.push(id)
                    return null
                }
            },
            (done) => setLoading({ done, total: wanted.length }),
        )
        const found = loaded.filter((e): e is IdCardEmployee => e !== null)
        setEmployees((prev) => [...prev, ...found])
        setIds([])
        setLoading(null)
        if (found.length) toast.success(`${found.length} employee${found.length === 1 ? "" : "s"} added.`)
        if (missing.length) toast.error(`Not found: ${missing.join(", ")}`)
    }

    const toggleDesign = (id: string) =>
        setDesignIds((cur) => (cur.includes(id) ? (cur.length > 1 ? cur.filter((d) => d !== id) : cur) : [...cur, id]))

    const downloadPdf = async () => {
        const root = printRootRef.current
        if (!root || sheets.length === 0) return
        const pages = Array.from(root.querySelectorAll<HTMLElement>(".idcard-sheet"))
        setPdfProgress({ done: 0, total: pages.length })
        // html2canvas can miss content far off screen: bring the pages to the origin (behind the app) while capturing.
        root.style.left = "0"
        root.style.zIndex = "-1"
        try {
            await document.fonts?.ready
            const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import("jspdf"), import("html2canvas-pro")])
            const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true })
            for (let i = 0; i < pages.length; i++) {
                const canvas = await html2canvas(pages[i], { scale: 3, backgroundColor: "#ffffff", useCORS: true, logging: false })
                if (i > 0) pdf.addPage()
                pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297)
                setPdfProgress({ done: i + 1, total: pages.length })
            }
            pdf.save(`ID-Cards_${format(new Date(), "yyyyMMdd-HHmm")}.pdf`)
        } catch (err) {
            console.error("ID card PDF export failed", err)
            toast.error("Couldn't create the PDF. Use Print and choose \"Save as PDF\" instead.")
        } finally {
            root.style.left = ""
            root.style.zIndex = ""
            setPdfProgress(null)
        }
    }

    const preview = employees[0] ?? SAMPLE

    return (
        <div className="flex flex-col gap-6 p-4 md:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
                        <IconId className="size-6 text-primary" /> Employee ID Card
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Choose employees and designs, then print or download. Up to 12 cards per A4 page, front and back together.
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" className="gap-2" disabled={!sheets.length || busy} onClick={() => window.print()}>
                        <IconPrinter className="size-4" /> Print
                    </Button>
                    <Button className="gap-2" disabled={!sheets.length || busy} onClick={downloadPdf}>
                        {pdfProgress ? <IconLoader className="size-4 animate-spin" /> : <IconDownload className="size-4" />}
                        {pdfProgress ? `PDF ${pdfProgress.done}/${pdfProgress.total}` : "Download PDF"}
                    </Button>
                </div>
            </div>

            <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
                {/* Settings */}
                <div className="space-y-6">
                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <IconUsers className="size-4" /> Employees
                                <span className="ml-auto text-sm font-normal text-muted-foreground">{employees.length} selected</span>
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3 pt-4">
                            <EmployeeIdMultiSelect value={ids} onChange={setIds} status="Active" onEnter={loadEmployees} />
                            <p className="text-xs text-muted-foreground">Type or paste employee IDs (one or many), then add them.</p>
                            <Button className="w-full gap-2" disabled={!ids.length || busy} onClick={loadEmployees}>
                                {loading ? <IconLoader className="size-4 animate-spin" /> : <IconCheck className="size-4" />}
                                {loading ? `Loading ${loading.done}/${loading.total}` : `Add ${ids.length || ""} employee${ids.length === 1 ? "" : "s"}`}
                            </Button>
                            {employees.length > 0 && (
                                <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-1.5">
                                    {employees.map((e) => (
                                        <div key={e.key} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted/50">
                                            <div
                                                className="size-7 shrink-0 rounded-full bg-muted bg-cover bg-center"
                                                style={e.photo ? { backgroundImage: `url("${e.photo}")` } : undefined}
                                            />
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate font-medium">{e.nameEn}</p>
                                                <p className="truncate text-xs text-muted-foreground">
                                                    {e.employeeId} · {e.designation || "—"}
                                                    {!e.photo && " · no photo"}
                                                </p>
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="size-7"
                                                aria-label={`Remove ${e.nameEn}`}
                                                onClick={() => setEmployees((cur) => cur.filter((x) => x.key !== e.key))}
                                            >
                                                <IconX className="size-3.5" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {employees.length > 0 && (
                                <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setEmployees([])}>
                                    Clear all
                                </Button>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="text-base">Card settings</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4 pt-4">
                            <div className="space-y-1.5">
                                <Label>Language</Label>
                                <ToggleGroup type="single" variant="outline" value={lang} onValueChange={(v) => v && setLang(v as IdCardLang)} className="w-full">
                                    <ToggleGroupItem value="en" className="flex-1">English</ToggleGroupItem>
                                    <ToggleGroupItem value="bn" className="flex-1" style={{ fontFamily: "'Nirmala UI', 'Noto Sans Bengali', sans-serif" }}>
                                        বাংলা
                                    </ToggleGroupItem>
                                </ToggleGroup>
                            </div>
                            <div className="space-y-1.5">
                                <Label>Page layout (A4)</Label>
                                <ToggleGroup type="single" variant="outline" value={layout} onValueChange={(v) => v && setLayout(v as Layout)} className="w-full">
                                    <ToggleGroupItem value="12" className="flex-1">12 per page</ToggleGroupItem>
                                    <ToggleGroupItem value="6" className="flex-1">6 · actual size</ToggleGroupItem>
                                </ToggleGroup>
                                <p className="text-xs text-muted-foreground">
                                    {layout === "12"
                                        ? `3 rows × 4 columns. Cards print at ${Math.round(LAYOUTS["12"].scale * 100)}% (${(CARD_W_MM * LAYOUTS["12"].scale).toFixed(1)} × ${(CARD_H_MM * LAYOUTS["12"].scale).toFixed(1)} mm) so four fit across the page.`
                                        : "2 rows × 3 columns at the standard card size, 54 × 85.6 mm."}
                                </p>
                            </div>
                            <div className="space-y-1.5">
                                <Label>Print</Label>
                                <ToggleGroup type="single" variant="outline" value={sides} onValueChange={(v) => v && setSides(v as Sides)} className="w-full">
                                    <ToggleGroupItem value="both" className="flex-1">Front &amp; back</ToggleGroupItem>
                                    <ToggleGroupItem value="front" className="flex-1">Front</ToggleGroupItem>
                                    <ToggleGroupItem value="back" className="flex-1">Back</ToggleGroupItem>
                                </ToggleGroup>
                                {sides === "both" && (
                                    <p className="text-xs text-muted-foreground">
                                        {layout === "12"
                                            ? "Front and back on the same page: each front has its back right beside it. Print single-sided."
                                            : "Each front page is followed by its back page. Print double-sided, flip on the long edge."}
                                    </p>
                                )}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="issue">Issue date</Label>
                                    <Input id="issue" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value || issueDate)} />
                                </div>
                                <div className="space-y-1.5">
                                    <Label>Valid for</Label>
                                    <ToggleGroup type="single" variant="outline" value={String(validYears)} onValueChange={(v) => v && setValidYears(Number(v))} className="w-full">
                                        {[1, 2, 3, 5].map((y) => (
                                            <ToggleGroupItem key={y} value={String(y)} className="flex-1 px-0">{y}y</ToggleGroupItem>
                                        ))}
                                    </ToggleGroup>
                                </div>
                            </div>
                            <label className="flex items-center justify-between gap-3 text-sm">
                                <span>
                                    Cut guides
                                    <span className="block text-xs text-muted-foreground">Dashed lines around each card</span>
                                </span>
                                <Switch checked={guides} onCheckedChange={setGuides} />
                            </label>
                        </CardContent>
                    </Card>
                </div>

                <div className="min-w-0 space-y-6">
                    {/* Designs */}
                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="flex items-center gap-2 text-base">
                                Designs
                                <span className="ml-auto text-sm font-normal text-muted-foreground">
                                    {designIds.length} selected · pick one or more
                                </span>
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2 gap-4 pt-4 md:grid-cols-3 2xl:grid-cols-4">
                            {ID_CARD_DESIGNS.map((d) => {
                                const on = designIds.includes(d.id)
                                return (
                                    <button
                                        key={d.id}
                                        type="button"
                                        onClick={() => toggleDesign(d.id)}
                                        aria-pressed={on}
                                        className={cn(
                                            "group relative rounded-xl border-2 p-3 text-left transition-colors",
                                            on ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40",
                                        )}
                                    >
                                        <div className="flex justify-center gap-1.5" style={{ zoom: 0.62 }}>
                                            <div className="overflow-hidden rounded-[1mm] shadow-md ring-1 ring-black/10">
                                                <d.Front employee={preview} company={company} options={options} lang={lang} />
                                            </div>
                                            <div className="overflow-hidden rounded-[1mm] shadow-md ring-1 ring-black/10">
                                                <d.Back employee={preview} company={company} options={options} lang={lang} />
                                            </div>
                                        </div>
                                        <div className="mt-2.5 flex items-center gap-2">
                                            <span className="flex">
                                                {d.swatch.map((c) => (
                                                    <span key={c} className="-mr-1 size-3 rounded-full border border-background" style={{ background: c }} />
                                                ))}
                                            </span>
                                            <span className="ml-1 text-sm font-medium">{d.name}</span>
                                            <span
                                                className={cn(
                                                    "ml-auto flex size-5 items-center justify-center rounded-full border",
                                                    on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40",
                                                )}
                                            >
                                                {on && <IconCheck className="size-3.5" />}
                                            </span>
                                        </div>
                                    </button>
                                )
                            })}
                        </CardContent>
                    </Card>

                    {/* Pages */}
                    <Card>
                        <CardHeader className="border-b">
                            <CardTitle className="flex items-center gap-2 text-base">
                                Print preview
                                <span className="ml-auto text-sm font-normal text-muted-foreground">
                                    {sheets.length ? `${sheets.length} A4 page${sheets.length === 1 ? "" : "s"} · ${employees.length * designs.length * (sides === "both" ? 2 : 1)} card sides` : "No pages yet"}
                                </span>
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="pt-4">
                            {sheets.length === 0 ? (
                                <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-16 text-center text-sm text-muted-foreground">
                                    <IconId className="size-8" />
                                    Add employees to see the printable pages.
                                </div>
                            ) : (
                                <div className="flex flex-wrap gap-5">
                                    {sheets.map((s) => (
                                        <div key={s.key} className="space-y-1.5">
                                            <p className="text-xs text-muted-foreground">
                                                Page {s.page} · {s.design.name} · {s.label}
                                            </p>
                                            <div className="overflow-hidden rounded shadow-md ring-1 ring-black/10" style={{ zoom: 0.42 }}>
                                                <SheetView sheet={s} company={company} options={options} lang={lang} guides={guides} />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Full-size pages for printing and the PDF: off screen, shown alone when printing. */}
            {mounted &&
                createPortal(
                    <div id="idcard-print-root" ref={printRootRef} aria-hidden>
                        {sheets.map((s) => (
                            <SheetView key={s.key} sheet={s} company={company} options={options} lang={lang} guides={guides} />
                        ))}
                    </div>,
                    document.body,
                )}

            <style jsx global>{`
                .idc-card .sut {
                    font-family: "SutonnyMJ", serif;
                    font-size: 1.3em;
                    line-height: 1.05;
                }
                #idcard-print-root {
                    position: fixed;
                    left: -10000px;
                    top: 0;
                    pointer-events: none;
                }
                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 0;
                    }
                    html,
                    body {
                        background: #fff !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }
                    body > *:not(#idcard-print-root) {
                        display: none !important;
                    }
                    #idcard-print-root {
                        position: static;
                        left: auto;
                    }
                    #idcard-print-root .idcard-sheet {
                        break-after: page;
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }
                    #idcard-print-root .idcard-sheet:last-child {
                        break-after: auto;
                    }
                }
            `}</style>
        </div>
    )
}
