"use client"

import * as React from "react"
import { useParams, useRouter } from "next/navigation"
import { IconArrowLeft, IconLoader, IconPrinter } from "@tabler/icons-react"
import { addDays, format, isValid } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
    leaveStatusBn,
    leaveTypeNameBn,
    toBanglaDigits,
    useLeaveApplicationBundle,
    type LeaveApplicationBundle,
} from "@/components/leave/leave-application-data"
import { toBanglaBijoy } from "@/lib/bangla"

type Lang = "bn" | "en"
const LANG_KEY = "leave-print-lang"

/** Every label on the form, in both languages. */
const T = {
    bn: {
        title: "ছুটির আবেদনপত্র",
        appNo: "আবেদন নং",
        date: "তারিখ",
        applicant: "আবেদনকারীর তথ্য",
        name: "নাম",
        id: "কার্ড / আইডি নং",
        designation: "পদবি",
        department: "বিভাগ / সেকশন",
        joinDate: "যোগদানের তারিখ",
        phone: "মোবাইল নং",
        leaveDetails: "ছুটির বিবরণ",
        leaveType: "ছুটির ধরন",
        from: "হইতে",
        to: "পর্যন্ত",
        totalDays: "মোট দিন",
        days: "দিন",
        halfDay: "অর্ধদিবস",
        reason: "ছুটির কারণ",
        addressOnLeave: "ছুটিকালীন ঠিকানা",
        request: (days: string, from: string, to: string) =>
            `অতএব, বিনীত নিবেদন এই যে, আমাকে ${from} হইতে ${to} পর্যন্ত মোট ${days} দিনের ছুটি মঞ্জুর করিতে আপনার মর্জি হয়।`,
        applicantSign: "আবেদনকারীর স্বাক্ষর",
        office: "অফিস কর্তৃক পূরণীয়",
        balanceYear: (y: string) => `ছুটির হিসাব (${y})`,
        type: "ছুটির ধরন",
        entitled: "প্রাপ্য",
        taken: "ভোগকৃত",
        pending: "অপেক্ষমাণ",
        balance: "অবশিষ্ট",
        noBalance: "এই বছরের কোনো ছুটির হিসাব পাওয়া যায়নি",
        decision: "সিদ্ধান্ত",
        approved: "মঞ্জুর",
        rejected: "নামঞ্জুর",
        approvedDays: "মঞ্জুরকৃত দিন",
        status: "বর্তমান অবস্থা",
        signs: ["সুপারভাইজার / ইনচার্জ", "বিভাগীয় প্রধান", "এইচআর ও প্রশাসন", "অনুমোদনকারী (জিএম)"],
        slipTitle: "ছুটি শেষে যোগদানের প্রতিবেদন",
        slipNote: "এই অংশটি ছুটি শেষে কাজে যোগদানের সময় প্রশাসন শাখায় জমা দিতে হইবে।",
        approvedLeave: "মঞ্জুরকৃত ছুটি",
        expectedJoin: "যোগদানের নির্ধারিত তারিখ",
        actualJoin: "যোগদানের প্রকৃত তারিখ",
        hrSign: "এইচআর ও প্রশাসন",
    },
    en: {
        title: "LEAVE APPLICATION FORM",
        appNo: "Application No",
        date: "Date",
        applicant: "Applicant information",
        name: "Name",
        id: "Card / ID No",
        designation: "Designation",
        department: "Department / Section",
        joinDate: "Joining date",
        phone: "Mobile No",
        leaveDetails: "Leave details",
        leaveType: "Type of leave",
        from: "From",
        to: "To",
        totalDays: "Total days",
        days: "day(s)",
        halfDay: "Half day",
        reason: "Reason for leave",
        addressOnLeave: "Address during leave",
        request: (days: string, from: string, to: string) =>
            `I therefore request you to kindly grant me leave for ${days} day(s), from ${from} to ${to}.`,
        applicantSign: "Signature of applicant",
        office: "For office use only",
        balanceYear: (y: string) => `Leave balance (${y})`,
        type: "Leave type",
        entitled: "Entitled",
        taken: "Taken",
        pending: "Pending",
        balance: "Balance",
        noBalance: "No leave balance found for this year",
        decision: "Decision",
        approved: "Approved",
        rejected: "Rejected",
        approvedDays: "Days approved",
        status: "Current status",
        signs: ["Supervisor / In-charge", "Head of Department", "HR & Admin", "Approved by (GM)"],
        slipTitle: "REJOINING REPORT AFTER LEAVE",
        slipNote: "Submit this part to the Admin office when rejoining after leave.",
        approvedLeave: "Approved leave",
        expectedJoin: "Due to rejoin on",
        actualJoin: "Actually rejoined on",
        hrSign: "HR & Admin",
    },
} as const

function useLang(): [Lang, (l: Lang) => void] {
    const [lang, setLang] = React.useState<Lang>("bn")
    React.useEffect(() => {
        const saved = window.localStorage.getItem(LANG_KEY)
        if (saved === "bn" || saved === "en") setLang(saved)
    }, [])
    const update = React.useCallback((l: Lang) => {
        setLang(l)
        window.localStorage.setItem(LANG_KEY, l)
    }, [])
    return [lang, update]
}

export default function LeaveApplicationExportPage() {
    const params = useParams()
    const router = useRouter()
    const id = params.id as string
    const { bundle, isLoading, error } = useLeaveApplicationBundle(id)
    const [lang, setLang] = useLang()

    React.useEffect(() => {
        if (error) toast.error(error)
    }, [error])

    if (isLoading) {
        return (
            <div className="flex h-[50vh] items-center justify-center">
                <IconLoader className="size-8 animate-spin text-muted-foreground" />
            </div>
        )
    }
    if (!bundle) return null

    return (
        <div className="mx-auto flex max-w-[210mm] flex-col gap-4 py-6">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 print:hidden">
                <Button variant="ghost" className="gap-2 pl-0" onClick={() => router.back()}>
                    <IconArrowLeft className="size-4" /> Back
                </Button>
                <div className="flex items-center gap-2">
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        value={lang}
                        onValueChange={(v) => v && setLang(v as Lang)}
                        aria-label="Form language"
                    >
                        <ToggleGroupItem value="bn" className="px-3 font-bangla-unicode">বাংলা</ToggleGroupItem>
                        <ToggleGroupItem value="en" className="px-3">English</ToggleGroupItem>
                    </ToggleGroup>
                    <Button className="gap-2" onClick={() => window.print()}>
                        <IconPrinter className="size-4" /> Print / Save PDF
                    </Button>
                </div>
            </div>

            <LeaveForm bundle={bundle} lang={lang} />

            <style jsx global>{`
                .font-bangla-unicode {
                    font-family: "Noto Sans Bengali", "Nirmala UI", "Kalpurush", "SolaimanLipi", "Vrinda", system-ui, sans-serif;
                }
                /* Bangla on the form: Bijoy text in SutonnyMJ, which draws smaller than Latin text. */
                .leave-form .sut {
                    font-family: "SutonnyMJ", serif;
                    font-size: 1.3em;
                    line-height: 1.15;
                    font-weight: inherit;
                }
                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 0;
                    }
                    /* One sheet only: nothing else on the page may add height (and a blank second page). */
                    html,
                    body {
                        background: #fff !important;
                        width: 210mm;
                        height: 297mm;
                        overflow: hidden !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }
                    body * {
                        visibility: hidden;
                    }
                    .leave-form,
                    .leave-form * {
                        visibility: visible;
                    }
                    .leave-form {
                        position: fixed;
                        top: 0;
                        left: 0;
                        margin: 0 !important;
                        box-shadow: none !important;
                        border: 0 !important;
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }
                }
            `}</style>
        </div>
    )
}

const BENGALI = /[ঀ-৿]/

function LeaveForm({ bundle, lang }: { bundle: LeaveApplicationBundle; lang: Lang }) {
    const t = T[lang]
    const bn = lang === "bn"
    const { application: app, applicant, company, balances } = bundle

    /**
     * Bangla text in SutonnyMJ (Bijoy): Unicode is converted, saved Bijoy values (legacy) are shown as they are.
     * Anything else (English names, IDs) stays in the normal font so SutonnyMJ doesn't turn it into Bangla glyphs.
     */
    const L = (text?: string | null, legacy = false): React.ReactNode => {
        if (!text) return ""
        if (!bn) return text
        if (BENGALI.test(text)) return <span className="sut">{toBanglaBijoy(text)}</span>
        if (legacy) return <span className="sut">{text}</span>
        return text
    }

    const num = (v: string | number) => (bn ? toBanglaDigits(v) : String(v))
    const date = (v?: string | Date | null) => {
        if (!v) return ""
        const d = v instanceof Date ? v : new Date(v)
        return isValid(d) ? num(format(d, "dd/MM/yyyy")) : ""
    }

    const companyName = bn && company?.companyNameBn ? L(company.companyNameBn, true) : company?.companyNameEn || ""
    const companyAddress = bn && company?.addressBn ? L(company.addressBn, true) : company?.addressEn || ""
    const name = bn && applicant.nameBn ? L(applicant.nameBn, true) : app.employeeName
    const leaveName = (code?: string | null, nm?: string | null) => (bn ? leaveTypeNameBn(code, nm) : nm || code || "Leave")
    const days = num(app.totalDays)
    const year = num(isValid(new Date(app.startDate)) ? new Date(app.startDate).getFullYear() : new Date().getFullYear())
    const rejoin = isValid(new Date(app.endDate)) ? addDays(new Date(app.endDate), 1) : null
    const appNo = app.id.replace(/-/g, "").slice(0, 8).toUpperCase()
    const approved = app.status === "Approved"

    // Always one A4 page: if the content is taller than the sheet (many leave types, a long reason), shrink it to fit.
    const sheetRef = React.useRef<HTMLDivElement>(null)
    const bodyRef = React.useRef<HTMLDivElement>(null)
    const [zoom, setZoom] = React.useState(1)
    React.useLayoutEffect(() => {
        const fit = () => {
            const sheet = sheetRef.current
            const body = bodyRef.current
            if (!sheet || !body) return
            const style = getComputedStyle(sheet)
            const available = sheet.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
            body.style.zoom = "1"
            const needed = body.scrollHeight
            const next = needed > available ? Math.max(0.6, Math.floor((available / needed) * 1000) / 1000) : 1
            body.style.zoom = String(next)
            setZoom(next)
        }
        fit()
        let cancelled = false
        void document.fonts?.ready.then(() => {
            if (!cancelled) fit()
        })
        return () => {
            cancelled = true
        }
    }, [bundle, lang])

    // The leave types listed with tick boxes: the employee's balances, or just the applied type.
    const typeChoices = balances.length
        ? balances.map((b) => ({ id: b.leaveTypeId, label: leaveName(b.leaveCode, b.leaveName) }))
        : [{ id: app.leaveTypeId, label: leaveName(app.leaveCode, app.leaveTypeName) }]

    return (
        <div
            ref={sheetRef}
            lang={lang}
            className="leave-form mx-auto h-[297mm] w-[210mm] shrink-0 overflow-hidden bg-white p-[10mm] text-[13px] leading-relaxed text-neutral-900 shadow-lg ring-1 ring-black/5"
        >
            <div ref={bodyRef} className="flex min-h-full flex-col" style={{ zoom }}>
            {/* Letterhead */}
            <header className="flex items-center gap-4 border-b-2 border-neutral-900 pb-3">
                {company?.logoPath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={company.logoPath} alt="" className="size-14 object-contain" />
                ) : (
                    <div className="flex size-14 items-center justify-center rounded-md bg-neutral-900 text-2xl font-bold text-white">
                        {(company?.companyNameEn || "C").charAt(0)}
                    </div>
                )}
                <div className="flex-1 text-center">
                    <h1 className="text-xl font-bold leading-tight">{companyName}</h1>
                    {companyAddress && <p className="text-xs text-neutral-600">{companyAddress}</p>}
                </div>
                <div className="w-14" aria-hidden />
            </header>

            <div className="mt-4 flex items-end justify-between">
                <p className="text-xs">
                    {L(t.appNo)}: <span className="font-mono font-semibold">{appNo}</span>
                </p>
                <h2 className="rounded border-2 border-neutral-900 px-4 py-1 text-base font-bold tracking-wide">{L(t.title)}</h2>
                <p className="text-xs">
                    {L(t.date)}: <span className="font-semibold">{L(date(app.appliedDate))}</span>
                </p>
            </div>

            {/* Applicant */}
            <Section title={L(t.applicant)}>
                <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
                    <Field label={L(t.name)} value={name} />
                    <Field label={L(t.id)} value={app.employeeId} mono />
                    <Field label={L(t.designation)} value={app.designation} />
                    <Field label={L(t.department)} value={[app.department, applicant.section].filter(Boolean).join(" / ")} />
                    <Field label={L(t.joinDate)} value={L(date(applicant.joinDate))} />
                    <Field label={L(t.phone)} value={applicant.phone ? L(num(applicant.phone)) : ""} />
                </div>
            </Section>

            {/* Leave */}
            <Section title={L(t.leaveDetails)}>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                    <span className="font-medium">{L(t.leaveType)}:</span>
                    {typeChoices.map((c) => (
                        <span key={c.id} className="inline-flex items-center gap-1.5">
                            <Box checked={c.id === app.leaveTypeId} />
                            {L(c.label)}
                        </span>
                    ))}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-x-6">
                    <Field label={L(t.from)} value={L(date(app.startDate))} />
                    <Field label={L(t.to)} value={L(date(app.endDate))} />
                    <Field label={L(t.totalDays)} value={L(`${days} ${t.days}${app.isHalfDay ? ` (${t.halfDay})` : ""}`)} />
                </div>
                <div className="mt-2.5">
                    <Field label={L(t.reason)} value={L(app.reason, bn && !BENGALI.test(app.reason ?? "") && LEGACY.test(app.reason ?? ""))} />
                </div>
                <div className="mt-2.5">
                    <Field label={L(t.addressOnLeave)} value="" />
                    <div className="mt-4 border-b border-dotted border-neutral-500" />
                </div>
                <p className="mt-4">{L(t.request(days, date(app.startDate), date(app.endDate)))}</p>
                <div className="mt-8 flex justify-end">
                    <Signature label={L(t.applicantSign)} />
                </div>
            </Section>

            <div className="min-h-2 flex-1" aria-hidden />

            {/* Office */}
            <section className="mt-5 rounded border border-neutral-900">
                <p className="border-b border-neutral-900 bg-neutral-100 py-1 text-center text-sm font-bold">{L(t.office)}</p>
                <div className="space-y-3 p-3">
                    <p className="text-xs font-semibold">{L(t.balanceYear(year))}</p>
                    {balances.length ? (
                        <table className="w-full border-collapse text-center text-xs">
                            <thead>
                                <tr className="bg-neutral-100">
                                    <th className="border border-neutral-400 px-2 py-1 text-left">{L(t.type)}</th>
                                    <th className="border border-neutral-400 px-2 py-1">{L(t.entitled)}</th>
                                    <th className="border border-neutral-400 px-2 py-1">{L(t.taken)}</th>
                                    <th className="border border-neutral-400 px-2 py-1">{L(t.pending)}</th>
                                    <th className="border border-neutral-400 px-2 py-1">{L(t.balance)}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {balances.map((b) => (
                                    <tr key={b.id} className={b.leaveTypeId === app.leaveTypeId ? "font-semibold" : ""}>
                                        <td className="border border-neutral-400 px-2 py-1 text-left">{L(leaveName(b.leaveCode, b.leaveName))}</td>
                                        <td className="border border-neutral-400 px-2 py-1">{L(num(b.entitledDays + b.openingBalance + b.carryForwardDays))}</td>
                                        <td className="border border-neutral-400 px-2 py-1">{L(num(b.usedDays))}</td>
                                        <td className="border border-neutral-400 px-2 py-1">{L(num(b.pendingDays))}</td>
                                        <td className="border border-neutral-400 px-2 py-1">{L(num(b.balanceDays))}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <p className="text-xs text-neutral-500">{L(t.noBalance)}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 pt-1">
                        <span className="font-medium">{L(t.decision)}:</span>
                        <span className="inline-flex items-center gap-1.5">
                            <Box checked={approved} /> {L(t.approved)}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <Box checked={app.status === "Rejected"} /> {L(t.rejected)}
                        </span>
                        <span>
                            {L(t.approvedDays)}:{" "}
                            <span className="inline-block min-w-16 border-b border-dotted border-neutral-500 text-center">
                                {approved ? L(days) : ""}
                            </span>
                        </span>
                        <span className="ml-auto text-xs text-neutral-600">
                            {L(t.status)}:{" "}
                            <span className="font-semibold text-neutral-900">{bn ? L(leaveStatusBn(app.status)) : app.status}</span>
                        </span>
                    </div>
                    <div className="grid grid-cols-4 gap-4 pt-10">
                        {t.signs.map((s) => (
                            <Signature key={s} label={L(s)} small />
                        ))}
                    </div>
                </div>
            </section>

            <div className="min-h-2 flex-1" aria-hidden />

            {/* Rejoining slip */}
            <div className="my-4 flex items-center gap-2 text-[10px] text-neutral-500">
                <span>✂</span>
                <span className="flex-1 border-t border-dashed border-neutral-500" />
            </div>
            <section>
                <div className="text-center">
                    <p className="font-bold">{companyName}</p>
                    <p className="text-sm font-semibold underline underline-offset-4">{L(t.slipTitle)}</p>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-x-6 gap-y-2.5">
                    <Field label={L(t.name)} value={name} />
                    <Field label={L(t.id)} value={app.employeeId} mono />
                    <Field label={L(t.designation)} value={app.designation} />
                    <Field label={L(t.approvedLeave)} value={approved ? L(`${date(app.startDate)} – ${date(app.endDate)}`) : ""} />
                    <Field label={L(t.expectedJoin)} value={approved ? L(date(rejoin)) : ""} />
                    <Field label={L(t.actualJoin)} value="" />
                </div>
                <div className="mt-10 flex items-end justify-between gap-6">
                    <Signature label={L(t.applicantSign)} small />
                    <p className="max-w-[45%] text-center text-[11px] text-neutral-600">{L(t.slipNote)}</p>
                    <Signature label={L(t.hrSign)} small />
                </div>
            </section>
            </div>
        </div>
    )
}

/** Characters only found in Bijoy/ANSI Bangla (a reason typed in SutonnyMJ). */
const LEGACY = /[ -ÿŒœŠšŸƒ‘-”†‡•…‰‹›ˆ˜]/

function Section({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
    return (
        <section className="mt-5">
            <p className="mb-2.5 border-b border-neutral-300 pb-1 text-sm font-bold">{title}</p>
            {children}
        </section>
    )
}

function Field({ label, value, mono }: { label: React.ReactNode; value?: React.ReactNode; mono?: boolean }) {
    return (
        <div className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-neutral-600">{label}:</span>
            <span
                className={`min-h-[1.4em] min-w-0 flex-1 border-b border-dotted border-neutral-500 px-1 font-medium ${mono ? "font-mono" : ""}`}
            >
                {value || " "}
            </span>
        </div>
    )
}

function Box({ checked }: { checked: boolean }) {
    return (
        <span className="inline-flex size-3.5 items-center justify-center border border-neutral-900 text-[10px] leading-none">
            {checked ? "✓" : ""}
        </span>
    )
}

function Signature({ label, small }: { label: React.ReactNode; small?: boolean }) {
    return (
        <div className={`text-center ${small ? "text-[11px]" : "min-w-[55mm] text-xs"}`}>
            <div className="mb-1 border-t border-neutral-900" />
            {label}
        </div>
    )
}
