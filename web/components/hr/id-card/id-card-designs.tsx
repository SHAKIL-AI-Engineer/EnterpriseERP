/*
 * Card images are drawn as CSS backgrounds (not <img> with object-fit), and shapes use SVG or transforms, because
 * the PDF export (html2canvas) does not support object-fit, clip-path or writing-mode.
 */
import * as React from "react"
import { encodeCode128B } from "@/lib/barcode128"
import {
    CARD_H_MM,
    CARD_W_MM,
    initials,
    useCardText,
    type IdCardCompany,
    type IdCardProps,
} from "@/components/hr/id-card/id-card-types"

// ---------------------------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------------------------

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
    return (
        <div
            className="idc-card relative overflow-hidden bg-white text-neutral-900"
            style={{ width: `${CARD_W_MM}mm`, height: `${CARD_H_MM}mm`, fontSize: "6.6pt", lineHeight: 1.25, ...style }}
        >
            {children}
        </div>
    )
}

function Photo({
    src,
    name,
    w,
    h,
    radius = "1.5mm",
    border,
    bg = "#e5e7eb",
}: {
    src?: string
    name: string
    w: number
    h: number
    radius?: string
    border?: string
    bg?: string
}) {
    const style: React.CSSProperties = { width: `${w}mm`, height: `${h}mm`, borderRadius: radius, border, background: bg }
    return src ? (
        <div
            role="img"
            aria-label={name}
            className="shrink-0"
            style={{ ...style, backgroundImage: `url("${src}")`, backgroundSize: "cover", backgroundPosition: "center top", backgroundRepeat: "no-repeat" }}
        />
    ) : (
        <div className="flex items-center justify-center font-bold text-neutral-500" style={{ ...style, fontSize: `${w * 0.9}pt` }}>
            {initials(name)}
        </div>
    )
}

function Logo({ company, size, color = "#111827", text = "#fff" }: { company: IdCardCompany; size: number; color?: string; text?: string }) {
    return company.logo ? (
        <div className="shrink-0" style={{ width: `${size}mm`, height: `${size}mm`, ...contain(company.logo) }} />
    ) : (
        <div
            className="flex shrink-0 items-center justify-center rounded font-bold"
            style={{ width: `${size}mm`, height: `${size}mm`, background: color, color: text, fontSize: `${size * 1.6}pt` }}
        >
            {(company.nameEn || "C").charAt(0)}
        </div>
    )
}

function contain(src: string): React.CSSProperties {
    return { backgroundImage: `url("${src}")`, backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat" }
}

type Row = [React.ReactNode, React.ReactNode]

function Rows({ rows, labelColor = "#6b7280", labelWidth = "15mm", gap = "0.6mm" }: { rows: Row[]; labelColor?: string; labelWidth?: string; gap?: string }) {
    return (
        <div className="grid" style={{ gridTemplateColumns: `${labelWidth} auto 1fr`, rowGap: gap, columnGap: "1mm" }}>
            {rows
                .filter(([, v]) => v)
                .map(([label, value], i) => (
                    <React.Fragment key={i}>
                        <span style={{ color: labelColor }}>{label}</span>
                        <span style={{ color: labelColor }}>:</span>
                        <span className="min-w-0 truncate font-semibold">{value}</span>
                    </React.Fragment>
                ))}
        </div>
    )
}

export function Barcode({ value, height = 7, color = "#111827", width = 38 }: { value: string; height?: number; color?: string; width?: number }) {
    const modules = encodeCode128B(value)
    const total = modules.reduce((a, b) => a + b, 0)
    let x = 0
    const bars: React.ReactNode[] = []
    modules.forEach((w, i) => {
        if (i % 2 === 0) bars.push(<rect key={i} x={x} y={0} width={w} height={10} fill={color} />)
        x += w
    })
    return (
        <svg viewBox={`0 0 ${total} 10`} preserveAspectRatio="none" style={{ width: `${width}mm`, height: `${height}mm`, display: "block" }}>
            {bars}
        </svg>
    )
}

function useFrontRows(p: IdCardProps): Row[] {
    const x = useCardText(p)
    const e = p.employee
    return [
        [x.L(x.t.idNo), <span key="id" className="font-mono">{e.employeeId}</span>],
        [x.L(x.t.department), e.department],
        [x.L(x.t.section), e.section],
        [x.L(x.t.joinDate), x.date(e.joinDate)],
        [x.L(x.t.blood), e.bloodGroup],
    ]
}

// ---------------------------------------------------------------------------------------------------------------
// Back (shared layout, coloured per design)
// ---------------------------------------------------------------------------------------------------------------

type BackTheme = { accent: string; accent2?: string; dark?: boolean; bg?: string; radius?: boolean }

function Back(p: IdCardProps & { theme: BackTheme }) {
    const x = useCardText(p)
    const { theme: th, employee: e, company: c } = p
    const fg = th.dark ? "#f8fafc" : "#111827"
    const muted = th.dark ? "#cbd5e1" : "#6b7280"
    return (
        <Card style={{ background: th.bg ?? (th.dark ? "#0f172a" : "#fff"), color: fg }}>
            <div
                className="flex items-center gap-[1.5mm] px-[3mm] py-[2mm]"
                style={{ background: th.accent2 ? `linear-gradient(90deg, ${th.accent}, ${th.accent2})` : th.accent, color: "#fff" }}
            >
                <Logo company={c} size={6} color="rgba(255,255,255,.2)" />
                <div className="min-w-0 font-bold leading-tight" style={{ fontSize: "6.8pt" }}>
                    {x.companyName}
                </div>
            </div>

            <div className="space-y-[1.6mm] px-[3mm] pt-[2.5mm]">
                <Rows
                    labelColor={muted}
                    labelWidth="17mm"
                    rows={[
                        [x.L(x.t.blood), e.bloodGroup ? <b key="b" style={{ color: th.dark ? "#fca5a5" : "#b91c1c" }}>{e.bloodGroup}</b> : ""],
                        [x.L(x.t.nid), e.nid ? x.n(e.nid) : ""],
                        [x.L(x.t.dob), x.date(e.dateOfBirth)],
                        [x.L(x.t.phone), x.n(e.phone)],
                        [x.L(x.t.emergency), e.emergencyPhone ? x.n(e.emergencyPhone) : ""],
                        [x.L(x.t.issued), x.issued],
                        [x.L(x.t.valid), x.valid],
                    ]}
                />
                {e.address && (
                    <div>
                        <span style={{ color: muted }}>{x.L(x.t.address)}: </span>
                        <span className="font-medium">{x.L(e.address)}</span>
                    </div>
                )}
            </div>

            <div className="absolute inset-x-0 bottom-0 px-[3mm] pb-[2.5mm]">
                <div className="mb-[1.8mm] flex items-end justify-between gap-[2mm]">
                    <div className="text-center" style={{ width: "20mm" }}>
                        {c.signature ? (
                            <div style={{ height: "6mm", width: "20mm", ...contain(c.signature) }} />
                        ) : (
                            <div style={{ height: "6mm" }} />
                        )}
                        <div style={{ borderTop: `0.2mm solid ${fg}`, fontSize: "5.4pt", color: muted }}>{x.L(x.t.authSign)}</div>
                    </div>
                    <div className="rounded-sm bg-white p-[0.6mm]">
                        <Barcode value={e.employeeId} width={22} height={6} />
                        <div className="text-center font-mono text-neutral-900" style={{ fontSize: "5pt" }}>{e.employeeId}</div>
                    </div>
                </div>
                <div className="rounded-sm px-[1.5mm] py-[1.2mm]" style={{ background: th.dark ? "rgba(255,255,255,.06)" : "#f3f4f6", fontSize: "5.4pt" }}>
                    <div style={{ color: muted }}>{x.L(x.t.returnTo)}</div>
                    <div className="font-semibold">{x.companyName}</div>
                    {x.companyAddress && <div>{x.companyAddress}</div>}
                    {(c.phone || c.email) && (
                        <div className="truncate">
                            {[c.phone ? x.n(c.phone) : null, c.email]
                                .filter(Boolean)
                                .map((v, i) => (
                                    <React.Fragment key={i}>
                                        {i > 0 && " · "}
                                        {v}
                                    </React.Fragment>
                                ))}
                        </div>
                    )}
                </div>
                <div className="mt-[1.2mm] text-center italic" style={{ fontSize: "5pt", color: muted }}>
                    {x.L(x.t.property)}
                </div>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Classic: header band, photo across it, footer bar
// ---------------------------------------------------------------------------------------------------------------

function ClassicFront(p: IdCardProps) {
    const x = useCardText(p)
    const accent = "#0f766e"
    return (
        <Card>
            <div className="flex h-[24mm] flex-col items-center px-[3mm] pt-[2.5mm] text-center text-white" style={{ background: accent }}>
                <div className="flex items-center gap-[1.5mm]">
                    <Logo company={p.company} size={6.5} color="rgba(255,255,255,.2)" />
                    <div className="text-left font-bold leading-tight" style={{ fontSize: "7pt" }}>{x.companyName}</div>
                </div>
            </div>
            <div className="-mt-[12mm] flex justify-center">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={22} h={26} border="0.8mm solid #fff" />
            </div>
            <div className="mt-[1.5mm] px-[3mm] text-center">
                <div className="font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="font-semibold" style={{ color: accent, fontSize: "7pt" }}>{p.employee.designation}</div>
            </div>
            <div className="mt-[2mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} />
            </div>
            <div className="absolute inset-x-0 bottom-0 py-[1.5mm] text-center font-bold tracking-widest text-white" style={{ background: accent, fontSize: "6.5pt" }}>
                {x.L(x.t.cardTitle)}
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Corporate: diagonal navy header, round photo
// ---------------------------------------------------------------------------------------------------------------

function CorporateFront(p: IdCardProps) {
    const x = useCardText(p)
    const navy = "#1e3a8a"
    const sky = "#38bdf8"
    return (
        <Card>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-x-0 top-0 block" style={{ width: "100%", height: "36mm" }}>
                <polygon points="0,0 100,0 100,58 0,96" fill={navy} />
                <polygon points="0,96 100,58 100,64 0,100" fill={sky} />
            </svg>
            <div className="relative flex items-center gap-[1.5mm] px-[3mm] pt-[3mm] text-white">
                <Logo company={p.company} size={7} color="rgba(255,255,255,.2)" />
                <div className="font-bold leading-tight" style={{ fontSize: "7pt" }}>{x.companyName}</div>
            </div>
            <div className="relative mt-[3mm] flex justify-center">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={24} h={24} radius="50%" border={`0.9mm solid ${sky}`} />
            </div>
            <div className="mt-[2mm] px-[3mm] text-center">
                <div className="font-bold uppercase leading-tight" style={{ fontSize: "8.5pt", color: navy }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="mx-auto mt-[0.8mm] inline-block rounded-full px-[2mm] py-[0.3mm] font-semibold text-white" style={{ background: navy, fontSize: "6.5pt" }}>
                    {p.employee.designation}
                </div>
            </div>
            <div className="mt-[2mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} labelColor="#475569" />
            </div>
            <div className="absolute inset-x-0 bottom-0 h-[3mm]" style={{ background: `linear-gradient(90deg, ${navy}, ${sky})` }} />
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Minimal: white, side stripe, large ID
// ---------------------------------------------------------------------------------------------------------------

function MinimalFront(p: IdCardProps) {
    const x = useCardText(p)
    const ink = "#111827"
    return (
        <Card>
            <div className="absolute inset-y-0 left-0 w-[2.5mm]" style={{ background: ink }} />
            <div className="pl-[6mm] pr-[3mm] pt-[3.5mm]">
                <div className="flex items-center gap-[1.5mm]">
                    <Logo company={p.company} size={6} />
                    <div className="font-bold leading-tight" style={{ fontSize: "6.8pt" }}>{x.companyName}</div>
                </div>
                <div className="mt-[3.5mm]">
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={21} h={25} radius="0.8mm" />
                </div>
                <div className="mt-[2.5mm] font-bold leading-tight" style={{ fontSize: "9.5pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="mb-[2mm] font-medium" style={{ color: "#4b5563", fontSize: "7pt" }}>{p.employee.designation}</div>
                <Rows rows={useFrontRows(p).slice(1)} labelWidth="14mm" />
            </div>
            <div className="absolute bottom-[3mm] left-[6mm] right-[3mm] border-t pt-[1mm]" style={{ borderColor: ink }}>
                <div style={{ fontSize: "5.5pt", color: "#6b7280" }}>{x.L(x.t.idNo)}</div>
                <div className="font-mono font-bold tracking-wider" style={{ fontSize: "11pt" }}>{p.employee.employeeId}</div>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Gradient: curved purple-pink header, round photo
// ---------------------------------------------------------------------------------------------------------------

function GradientFront(p: IdCardProps) {
    const x = useCardText(p)
    const a = "#7c3aed"
    const b = "#db2777"
    return (
        <Card>
            <div className="absolute -left-[10mm] -right-[10mm] top-0 h-[32mm]" style={{ background: `linear-gradient(135deg, ${a}, ${b})`, borderRadius: "0 0 50% 50%" }} />
            <div className="relative px-[3mm] pt-[3mm] text-center text-white">
                <div className="flex items-center justify-center gap-[1.5mm]">
                    <Logo company={p.company} size={6} color="rgba(255,255,255,.25)" />
                    <div className="font-bold leading-tight" style={{ fontSize: "7pt" }}>{x.companyName}</div>
                </div>
            </div>
            <div className="relative mt-[4mm] flex justify-center">
                <div className="rounded-full p-[0.8mm]" style={{ background: "#fff", boxShadow: "0 0.5mm 1.5mm rgba(0,0,0,.2)" }}>
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={23} h={23} radius="50%" />
                </div>
            </div>
            <div className="mt-[2mm] px-[3mm] text-center">
                <div className="font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="font-semibold" style={{ fontSize: "7pt", color: a }}>
                    {p.employee.designation}
                </div>
            </div>
            <div className="mt-[2mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} />
            </div>
            <div className="absolute inset-x-0 bottom-0 h-[2mm]" style={{ background: `linear-gradient(90deg, ${a}, ${b})` }} />
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Executive: dark navy with gold
// ---------------------------------------------------------------------------------------------------------------

function ExecutiveFront(p: IdCardProps) {
    const x = useCardText(p)
    const gold = "#d4af37"
    return (
        <Card style={{ background: "#0f172a", color: "#f8fafc" }}>
            <div className="absolute inset-[1.5mm] rounded-sm" style={{ border: `0.25mm solid ${gold}` }} />
            <div className="relative px-[4mm] pt-[4mm] text-center">
                <div className="flex items-center justify-center gap-[1.5mm]">
                    <Logo company={p.company} size={6} color={gold} text="#0f172a" />
                    <div className="font-bold leading-tight" style={{ fontSize: "7pt", color: gold }}>{x.companyName}</div>
                </div>
                <div className="mx-auto mt-[3.5mm] inline-block rounded-full p-[0.7mm]" style={{ background: gold }}>
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={23} h={23} radius="50%" bg="#334155" />
                </div>
                <div className="mt-[2mm] font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#94a3b8" }}>{x.subName}</div>}
                <div className="font-semibold uppercase tracking-wide" style={{ color: gold, fontSize: "6.5pt" }}>{p.employee.designation}</div>
                <div className="mx-auto my-[2mm] h-[0.25mm] w-[20mm]" style={{ background: gold }} />
            </div>
            <div className="relative px-[5mm]">
                <Rows rows={useFrontRows(p)} labelColor="#94a3b8" />
            </div>
            <div className="absolute inset-x-0 bottom-[3mm] text-center font-bold tracking-[0.3em]" style={{ color: gold, fontSize: "6pt" }}>
                {x.L(x.t.cardTitle)}
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Wave: orange waves top and bottom
// ---------------------------------------------------------------------------------------------------------------

function Wave({ color, flip }: { color: string; flip?: boolean }) {
    return (
        <svg viewBox="0 0 540 120" preserveAspectRatio="none" className="block w-full" style={{ height: "8mm", transform: flip ? "scaleY(-1)" : undefined }}>
            <path d="M0,0 H540 V60 C420,120 320,20 200,70 C120,104 60,90 0,70 Z" fill={color} />
            <path d="M0,70 C60,90 120,104 200,70 C320,20 420,120 540,60 V75 C420,135 320,35 200,85 C120,119 60,105 0,85 Z" fill={color} opacity=".35" />
        </svg>
    )
}

function WaveFront(p: IdCardProps) {
    const x = useCardText(p)
    const c = "#ea580c"
    return (
        <Card>
            <div className="px-[3mm] pb-[1mm] pt-[2.5mm] text-white" style={{ background: c }}>
                <div className="flex items-center gap-[1.5mm]">
                    <Logo company={p.company} size={6.5} color="rgba(255,255,255,.25)" />
                    <div className="font-bold leading-tight" style={{ fontSize: "7pt" }}>{x.companyName}</div>
                </div>
            </div>
            <Wave color={c} />
            <div className="-mt-[2mm] flex justify-center">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={22} h={26} radius="2mm" border={`0.7mm solid ${c}`} />
            </div>
            <div className="mt-[1.5mm] px-[3mm] text-center">
                <div className="font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="font-semibold" style={{ color: c, fontSize: "7pt" }}>{p.employee.designation}</div>
            </div>
            <div className="mt-[1.5mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} />
            </div>
            <div className="absolute inset-x-0 bottom-0">
                <Wave color={c} flip />
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Bold: red side band with vertical company name
// ---------------------------------------------------------------------------------------------------------------

function BoldFront(p: IdCardProps) {
    const x = useCardText(p)
    const red = "#b91c1c"
    return (
        <Card>
            <div className="absolute inset-y-0 left-0 flex w-[11mm] flex-col items-center py-[3mm] text-white" style={{ background: red }}>
                <Logo company={p.company} size={6.5} color="rgba(255,255,255,.2)" />
                <div
                    className="absolute overflow-hidden whitespace-nowrap text-center font-bold tracking-wide"
                    style={{ left: "50%", top: "calc(50% + 5mm)", width: "62mm", transform: "translate(-50%, -50%) rotate(-90deg)", fontSize: "7pt" }}
                >
                    {x.companyName}
                </div>
            </div>
            <div className="ml-[11mm] px-[3mm] pt-[4mm]">
                <div className="font-bold tracking-widest" style={{ color: red, fontSize: "6pt" }}>{x.L(x.t.cardTitle)}</div>
                <div className="mt-[2mm]">
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={24} h={28} radius="1mm" border={`0.6mm solid ${red}`} />
                </div>
                <div className="mt-[2mm] font-extrabold uppercase leading-tight" style={{ fontSize: "8.5pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="mb-[1.8mm] font-semibold" style={{ color: red, fontSize: "6.8pt" }}>{p.employee.designation}</div>
                <Rows rows={useFrontRows(p)} labelWidth="13mm" />
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Elegant: cream with teal double frame
// ---------------------------------------------------------------------------------------------------------------

function ElegantFront(p: IdCardProps) {
    const x = useCardText(p)
    const teal = "#115e59"
    return (
        <Card style={{ background: "#fbf8f1" }}>
            <div className="absolute inset-[1.8mm]" style={{ border: `0.45mm solid ${teal}` }} />
            <div className="absolute inset-[2.8mm]" style={{ border: `0.2mm solid ${teal}` }} />
            <div className="relative px-[4.5mm] pt-[4.5mm] text-center">
                <Logo company={p.company} size={7} color={teal} />
                <div className="mt-[1mm] font-bold leading-tight" style={{ color: teal, fontSize: "7pt", fontFamily: "Georgia, serif" }}>
                    {x.companyName}
                </div>
                <div className="mx-auto mt-[2.5mm] inline-block">
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={21} h={25} radius="3mm" border={`0.5mm solid ${teal}`} />
                </div>
                <div className="mt-[1.5mm] font-bold leading-tight" style={{ fontSize: "9pt", fontFamily: "Georgia, serif" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="italic" style={{ color: teal, fontSize: "7pt" }}>{p.employee.designation}</div>
            </div>
            <div className="relative mt-[2mm] px-[5.5mm]">
                <Rows rows={useFrontRows(p)} />
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 9. Ribbon: white card, purple ribbon across the middle behind the photo
// ---------------------------------------------------------------------------------------------------------------

function RibbonFront(p: IdCardProps) {
    const x = useCardText(p)
    const c = "#6d28d9"
    return (
        <Card>
            <div className="flex items-center justify-center gap-[1.5mm] px-[3mm] pt-[3mm]">
                <Logo company={p.company} size={6.5} color={c} />
                <div className="font-bold leading-tight" style={{ fontSize: "7pt", color: c }}>{x.companyName}</div>
            </div>
            <div className="relative mt-[3mm] flex h-[27mm] items-center justify-center">
                <div className="absolute inset-x-0 h-[11mm]" style={{ top: "8mm", background: c }} />
                <div className="absolute inset-x-0 h-[13mm]" style={{ top: "7mm", borderTop: `0.3mm solid ${c}`, borderBottom: `0.3mm solid ${c}` }} />
                <div className="relative">
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={22} h={26} radius="1mm" border="0.8mm solid #fff" />
                </div>
            </div>
            <div className="mt-[2mm] px-[3mm] text-center">
                <div className="font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="font-semibold" style={{ color: c, fontSize: "7pt" }}>{p.employee.designation}</div>
            </div>
            <div className="mt-[2mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} />
            </div>
            <div className="absolute inset-x-0 bottom-[2.5mm] text-center font-bold tracking-widest" style={{ color: c, fontSize: "6pt" }}>
                {x.L(x.t.cardTitle)}
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 10. Tech: dark with cyan grid and corner brackets
// ---------------------------------------------------------------------------------------------------------------

function TechGrid({ color }: { color: string }) {
    const lines: React.ReactNode[] = []
    for (let i = 1; i < 12; i++) lines.push(<line key={`v${i}`} x1={i * 10} y1={0} x2={i * 10} y2={160} stroke={color} strokeWidth={0.3} />)
    for (let i = 1; i < 16; i++) lines.push(<line key={`h${i}`} x1={0} y1={i * 10} x2={120} y2={i * 10} stroke={color} strokeWidth={0.3} />)
    return (
        <svg viewBox="0 0 120 160" preserveAspectRatio="none" className="absolute inset-0 block" style={{ width: "100%", height: "100%", opacity: 0.18 }}>
            {lines}
        </svg>
    )
}

function TechFront(p: IdCardProps) {
    const x = useCardText(p)
    const cyan = "#22d3ee"
    const corner = (pos: React.CSSProperties) => (
        <div className="absolute size-[4mm]" style={{ ...pos, borderColor: cyan, borderStyle: "solid", borderWidth: 0 }} />
    )
    return (
        <Card style={{ background: "#0b1220", color: "#e2e8f0" }}>
            <TechGrid color={cyan} />
            {corner({ top: "2mm", left: "2mm", borderTopWidth: "0.5mm", borderLeftWidth: "0.5mm" })}
            {corner({ top: "2mm", right: "2mm", borderTopWidth: "0.5mm", borderRightWidth: "0.5mm" })}
            {corner({ bottom: "2mm", left: "2mm", borderBottomWidth: "0.5mm", borderLeftWidth: "0.5mm" })}
            {corner({ bottom: "2mm", right: "2mm", borderBottomWidth: "0.5mm", borderRightWidth: "0.5mm" })}
            <div className="relative px-[4mm] pt-[4mm]">
                <div className="flex items-center gap-[1.5mm]">
                    <Logo company={p.company} size={6} color={cyan} text="#0b1220" />
                    <div className="font-bold leading-tight" style={{ fontSize: "6.8pt" }}>{x.companyName}</div>
                </div>
                <div className="mt-[3.5mm] flex justify-center">
                    <div className="p-[0.6mm]" style={{ border: `0.3mm solid ${cyan}` }}>
                        <Photo src={p.employee.photo} name={p.employee.nameEn} w={22} h={25} radius="0" bg="#1e293b" />
                    </div>
                </div>
                <div className="mt-[2mm] text-center font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div className="text-center" style={{ fontSize: "6pt", color: "#94a3b8" }}>{x.subName}</div>}
                <div className="text-center font-mono font-semibold uppercase" style={{ color: cyan, fontSize: "6.5pt" }}>
                    {p.employee.designation}
                </div>
                <div className="mt-[2mm]">
                    <Rows rows={useFrontRows(p)} labelColor="#64748b" />
                </div>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 11. Photo top: large photo across the top, name bar over it
// ---------------------------------------------------------------------------------------------------------------

function PhotoTopFront(p: IdCardProps) {
    const x = useCardText(p)
    const indigo = "#3730a3"
    return (
        <Card>
            <div className="relative">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={CARD_W_MM} h={42} radius="0" bg="#c7d2fe" />
                <div className="absolute left-[2.5mm] top-[2.5mm] flex items-center gap-[1mm] rounded-sm px-[1.2mm] py-[0.8mm]" style={{ background: "rgba(255,255,255,.9)" }}>
                    <Logo company={p.company} size={4.5} color={indigo} />
                    <div className="max-w-[36mm] truncate font-bold" style={{ fontSize: "5.8pt", color: indigo }}>{x.companyName}</div>
                </div>
                <div className="absolute inset-x-0 bottom-0 px-[3mm] py-[1.5mm] text-white" style={{ background: "rgba(55,48,163,.88)" }}>
                    <div className="font-bold leading-tight" style={{ fontSize: "8.5pt" }}>{x.name}</div>
                    <div style={{ fontSize: "6.5pt", color: "#c7d2fe" }}>{p.employee.designation}</div>
                </div>
            </div>
            {x.subName && <div className="px-[3mm] pt-[1mm]" style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
            <div className="mt-[2mm] px-[3mm]">
                <Rows rows={useFrontRows(p)} labelColor="#6366f1" />
            </div>
            <div className="absolute inset-x-0 bottom-0 flex h-[5mm] items-center justify-between px-[3mm] text-white" style={{ background: indigo, fontSize: "5.5pt" }}>
                <span className="font-bold tracking-widest">{x.L(x.t.cardTitle)}</span>
                <span className="font-mono">{p.employee.employeeId}</span>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 12. Bubbles: sky blue with decorative circles, round photo
// ---------------------------------------------------------------------------------------------------------------

function BubblesFront(p: IdCardProps) {
    const x = useCardText(p)
    const sky = "#0284c7"
    return (
        <Card style={{ background: "#f0f9ff" }}>
            <svg viewBox="0 0 54 86" preserveAspectRatio="none" className="absolute inset-0 block" style={{ width: "100%", height: "100%" }}>
                <circle cx="48" cy="6" r="16" fill={sky} opacity=".9" />
                <circle cx="36" cy="-2" r="10" fill="#38bdf8" opacity=".6" />
                <circle cx="2" cy="82" r="12" fill={sky} opacity=".85" />
                <circle cx="14" cy="90" r="8" fill="#38bdf8" opacity=".55" />
            </svg>
            <div className="relative px-[3.5mm] pt-[3.5mm]">
                <div className="flex items-center gap-[1.5mm]">
                    <Logo company={p.company} size={6} color={sky} />
                    <div className="max-w-[28mm] font-bold leading-tight" style={{ fontSize: "6.8pt", color: "#0c4a6e" }}>{x.companyName}</div>
                </div>
                <div className="mt-[3mm] flex justify-center">
                    <div className="rounded-full p-[0.7mm]" style={{ background: sky }}>
                        <Photo src={p.employee.photo} name={p.employee.nameEn} w={23} h={23} radius="50%" border="0.6mm solid #fff" />
                    </div>
                </div>
                <div className="mt-[1.8mm] text-center font-bold leading-tight" style={{ fontSize: "9pt", color: "#0c4a6e" }}>{x.name}</div>
                {x.subName && <div className="text-center" style={{ fontSize: "6pt", color: "#64748b" }}>{x.subName}</div>}
                <div className="text-center font-semibold" style={{ color: sky, fontSize: "7pt" }}>{p.employee.designation}</div>
                <div className="mt-[1.8mm]">
                    <Rows rows={useFrontRows(p)} labelColor="#0369a1" />
                </div>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 13. Safety: factory yellow with hazard stripes
// ---------------------------------------------------------------------------------------------------------------

function Hazard({ height = 3.5 }: { height?: number }) {
    const stripes: React.ReactNode[] = []
    for (let i = -2; i < 30; i++) stripes.push(<polygon key={i} points={`${i * 4},10 ${i * 4 + 2},10 ${i * 4 + 12},0 ${i * 4 + 10},0`} fill="#111827" />)
    return (
        <svg viewBox="0 0 108 10" preserveAspectRatio="none" className="block" style={{ width: "100%", height: `${height}mm`, background: "#facc15" }}>
            {stripes}
        </svg>
    )
}

function SafetyFront(p: IdCardProps) {
    const x = useCardText(p)
    return (
        <Card>
            <Hazard />
            <div className="flex items-center gap-[1.5mm] px-[3mm] py-[2mm]" style={{ background: "#111827", color: "#facc15" }}>
                <Logo company={p.company} size={6} color="#facc15" text="#111827" />
                <div className="font-bold leading-tight" style={{ fontSize: "7pt" }}>{x.companyName}</div>
            </div>
            <div className="mt-[2.5mm] flex gap-[2.5mm] px-[3mm]">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={20} h={24} radius="0.6mm" border="0.6mm solid #111827" />
                <div className="min-w-0 flex-1 pt-[0.5mm]">
                    <div className="font-extrabold uppercase leading-tight" style={{ fontSize: "8pt" }}>{x.name}</div>
                    {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                    <div className="mt-[1mm] inline-block rounded-sm px-[1.2mm] py-[0.3mm] font-bold" style={{ background: "#facc15", fontSize: "6.3pt" }}>
                        {p.employee.designation}
                    </div>
                    {p.employee.bloodGroup && (
                        <div className="mt-[1.5mm] font-bold" style={{ color: "#b91c1c", fontSize: "8pt" }}>{p.employee.bloodGroup}</div>
                    )}
                </div>
            </div>
            <div className="mt-[2.5mm] px-[3mm]">
                <Rows rows={useFrontRows(p).slice(0, 4)} />
            </div>
            <div className="absolute inset-x-0 bottom-0">
                <div className="py-[1mm] text-center font-bold tracking-widest" style={{ background: "#111827", color: "#facc15", fontSize: "6pt" }}>
                    {x.L(x.t.cardTitle)}
                </div>
                <Hazard height={3} />
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 14. Leaf: mint with a green leaf curve
// ---------------------------------------------------------------------------------------------------------------

function LeafFront(p: IdCardProps) {
    const x = useCardText(p)
    const green = "#15803d"
    return (
        <Card style={{ background: "#f0fdf4" }}>
            <svg viewBox="0 0 54 86" preserveAspectRatio="none" className="absolute inset-0 block" style={{ width: "100%", height: "100%" }}>
                <path d="M0,0 H54 V18 C38,30 18,12 0,26 Z" fill={green} />
                <path d="M0,26 C18,12 38,30 54,18 V21 C38,33 18,15 0,29 Z" fill="#86efac" />
                <path d="M54,86 H30 C38,78 46,80 54,72 Z" fill={green} opacity=".85" />
            </svg>
            <div className="relative flex items-center gap-[1.5mm] px-[3mm] pt-[3mm] text-white">
                <Logo company={p.company} size={6.5} color="rgba(255,255,255,.25)" />
                <div className="font-bold leading-tight" style={{ fontSize: "7pt" }}>{x.companyName}</div>
            </div>
            <div className="relative mt-[7mm] flex justify-center">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={22} h={25} radius="11mm 11mm 2mm 2mm" border={`0.7mm solid ${green}`} />
            </div>
            <div className="relative mt-[1.8mm] px-[3mm] text-center">
                <div className="font-bold leading-tight" style={{ fontSize: "9pt", color: "#14532d" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="font-semibold" style={{ color: green, fontSize: "7pt" }}>{p.employee.designation}</div>
            </div>
            <div className="relative mt-[1.8mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} labelColor="#166534" />
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 15. Monochrome: black top half, big type, photo offset
// ---------------------------------------------------------------------------------------------------------------

function MonoFront(p: IdCardProps) {
    const x = useCardText(p)
    return (
        <Card>
            <div className="h-[38mm] px-[3.5mm] pt-[3.5mm] text-white" style={{ background: "#0a0a0a" }}>
                <div className="flex items-center gap-[1.5mm]">
                    <Logo company={p.company} size={5.5} color="#fff" text="#0a0a0a" />
                    <div className="font-semibold leading-tight" style={{ fontSize: "6.5pt" }}>{x.companyName}</div>
                </div>
                <div className="mt-[4mm] font-black uppercase leading-[1.05]" style={{ fontSize: "10.5pt", letterSpacing: "0.02em", maxWidth: "26mm" }}>
                    {x.name}
                </div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#a3a3a3" }}>{x.subName}</div>}
                <div className="mt-[1mm]" style={{ fontSize: "6.5pt", color: "#d4d4d4" }}>{p.employee.designation}</div>
            </div>
            <div className="absolute right-[3mm] top-[18mm]">
                <Photo src={p.employee.photo} name={p.employee.nameEn} w={20} h={25} radius="0.5mm" border="0.7mm solid #fff" bg="#d4d4d4" />
            </div>
            <div className="mt-[6mm] px-[3.5mm]">
                <Rows rows={useFrontRows(p).slice(1)} labelColor="#737373" />
            </div>
            <div className="absolute inset-x-[3.5mm] bottom-[3mm] flex items-end justify-between border-t-[0.4mm] border-black pt-[1mm]">
                <div>
                    <div style={{ fontSize: "5.3pt", color: "#737373" }}>{x.L(x.t.idNo)}</div>
                    <div className="font-mono font-bold" style={{ fontSize: "9pt" }}>{p.employee.employeeId}</div>
                </div>
                <div className="font-bold tracking-widest" style={{ fontSize: "5.3pt" }}>{x.L(x.t.cardTitle)}</div>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// 16. Sunset: white header, maroon-to-orange footer with chevrons
// ---------------------------------------------------------------------------------------------------------------

function SunsetFront(p: IdCardProps) {
    const x = useCardText(p)
    const a = "#9f1239"
    const b = "#f97316"
    return (
        <Card>
            <div className="flex items-center gap-[1.5mm] border-b px-[3mm] py-[2.5mm]" style={{ borderColor: "#fde2e4" }}>
                <Logo company={p.company} size={6.5} color={a} />
                <div className="font-bold leading-tight" style={{ fontSize: "7pt", color: a }}>{x.companyName}</div>
            </div>
            <div className="mt-[3mm] flex justify-center">
                <div className="rounded-[2.5mm] p-[0.7mm]" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
                    <Photo src={p.employee.photo} name={p.employee.nameEn} w={22} h={26} radius="2mm" />
                </div>
            </div>
            <div className="mt-[1.8mm] px-[3mm] text-center">
                <div className="font-bold leading-tight" style={{ fontSize: "9pt" }}>{x.name}</div>
                {x.subName && <div style={{ fontSize: "6pt", color: "#6b7280" }}>{x.subName}</div>}
                <div className="font-semibold" style={{ color: a, fontSize: "7pt" }}>{p.employee.designation}</div>
            </div>
            <div className="mt-[1.8mm] px-[4mm]">
                <Rows rows={useFrontRows(p)} />
            </div>
            <div className="absolute inset-x-0 bottom-0 h-[6mm]" style={{ background: `linear-gradient(90deg, ${a}, ${b})` }}>
                <svg viewBox="0 0 54 6" preserveAspectRatio="none" className="block" style={{ width: "100%", height: "100%" }}>
                    {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                        <polyline key={i} points={`${i * 9 - 2},0.8 ${i * 9 + 1},3 ${i * 9 - 2},5.2`} fill="none" stroke="#fff" strokeWidth="0.5" opacity=".45" />
                    ))}
                </svg>
            </div>
        </Card>
    )
}

// ---------------------------------------------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------------------------------------------

export interface IdCardDesign {
    id: string
    name: string
    swatch: string[]
    Front: (p: IdCardProps) => React.ReactElement
    Back: (p: IdCardProps) => React.ReactElement
}

const back = (theme: BackTheme) =>
    function DesignBack(p: IdCardProps) {
        return <Back {...p} theme={theme} />
    }

export const ID_CARD_DESIGNS: IdCardDesign[] = [
    { id: "classic", name: "Classic Green", swatch: ["#0f766e", "#ffffff"], Front: ClassicFront, Back: back({ accent: "#0f766e" }) },
    { id: "corporate", name: "Corporate Blue", swatch: ["#1e3a8a", "#38bdf8"], Front: CorporateFront, Back: back({ accent: "#1e3a8a", accent2: "#38bdf8" }) },
    { id: "minimal", name: "Minimal", swatch: ["#111827", "#ffffff"], Front: MinimalFront, Back: back({ accent: "#111827" }) },
    { id: "gradient", name: "Gradient", swatch: ["#7c3aed", "#db2777"], Front: GradientFront, Back: back({ accent: "#7c3aed", accent2: "#db2777" }) },
    { id: "executive", name: "Executive Gold", swatch: ["#0f172a", "#d4af37"], Front: ExecutiveFront, Back: back({ accent: "#b8941f", dark: true }) },
    { id: "wave", name: "Orange Wave", swatch: ["#ea580c", "#ffffff"], Front: WaveFront, Back: back({ accent: "#ea580c" }) },
    { id: "bold", name: "Bold Red", swatch: ["#b91c1c", "#ffffff"], Front: BoldFront, Back: back({ accent: "#b91c1c" }) },
    { id: "elegant", name: "Elegant Teal", swatch: ["#115e59", "#fbf8f1"], Front: ElegantFront, Back: back({ accent: "#115e59", bg: "#fbf8f1" }) },
    { id: "ribbon", name: "Purple Ribbon", swatch: ["#6d28d9", "#ffffff"], Front: RibbonFront, Back: back({ accent: "#6d28d9" }) },
    { id: "tech", name: "Tech Cyan", swatch: ["#0b1220", "#22d3ee"], Front: TechFront, Back: back({ accent: "#0e7490", accent2: "#22d3ee", dark: true, bg: "#0b1220" }) },
    { id: "photo-top", name: "Photo Top", swatch: ["#3730a3", "#c7d2fe"], Front: PhotoTopFront, Back: back({ accent: "#3730a3" }) },
    { id: "bubbles", name: "Sky Bubbles", swatch: ["#0284c7", "#f0f9ff"], Front: BubblesFront, Back: back({ accent: "#0284c7", accent2: "#38bdf8", bg: "#f0f9ff" }) },
    { id: "safety", name: "Safety Yellow", swatch: ["#facc15", "#111827"], Front: SafetyFront, Back: back({ accent: "#111827" }) },
    { id: "leaf", name: "Green Leaf", swatch: ["#15803d", "#f0fdf4"], Front: LeafFront, Back: back({ accent: "#15803d", bg: "#f0fdf4" }) },
    { id: "mono", name: "Monochrome", swatch: ["#0a0a0a", "#ffffff"], Front: MonoFront, Back: back({ accent: "#0a0a0a" }) },
    { id: "sunset", name: "Sunset", swatch: ["#9f1239", "#f97316"], Front: SunsetFront, Back: back({ accent: "#9f1239", accent2: "#f97316" }) },
]
