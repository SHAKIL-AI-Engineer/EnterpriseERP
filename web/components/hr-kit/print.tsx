"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Print one element on its own: it is copied into a hidden iframe together
 * with the page's stylesheets (Tailwind, fonts incl. SutonnyMJ), so the
 * sidebar and other chrome never reach the paper.
 */
export function printElement(element: HTMLElement | null, title = "Print", landscape = false) {
  if (!element) return
  const iframe = document.createElement("iframe")
  iframe.setAttribute("aria-hidden", "true")
  Object.assign(iframe.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" })
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument
  const win = iframe.contentWindow
  if (!doc || !win) {
    iframe.remove()
    return
  }

  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((node) => node.outerHTML)
    .join("\n")

  doc.open()
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title.replace(/</g, "")}</title>${styles}
<style>
  @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 10mm; }
  html, body { background: #fff !important; color: #000 !important; }
  body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-sheet { box-shadow: none !important; margin: 0 auto !important; border: 0 !important; width: auto !important; min-height: 0 !important; padding: 0 !important; }
  .print-break { break-after: page; }
  [data-no-print] { display: none !important; }
  .print-only { display: block !important; }
  table { page-break-inside: auto; } tr { page-break-inside: avoid; }
</style></head><body>${element.outerHTML}</body></html>`)
  doc.close()

  const run = () => {
    win.focus()
    win.print()
    setTimeout(() => iframe.remove(), 1000)
  }
  // Wait for stylesheets and fonts inside the frame.
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts
  setTimeout(() => {
    if (fonts?.ready) fonts.ready.then(run, run)
    else run()
  }, 300)
}

/** An A4 portrait page used for letters and certificates. Scrolls sideways on small screens. */
export const A4Sheet = React.forwardRef<HTMLDivElement, { children: React.ReactNode; className?: string }>(
  function A4Sheet({ children, className }, ref) {
    return (
      <div className="overflow-x-auto rounded-xl border bg-muted/40 p-3 sm:p-6">
        <div
          ref={ref}
          className={cn(
            "print-sheet mx-auto min-h-[297mm] w-[210mm] bg-white px-[18mm] py-[16mm] text-[13px] leading-relaxed text-neutral-900 shadow-md",
            className,
          )}
        >
          {children}
        </div>
      </div>
    )
  },
)

export interface LetterheadCompany {
  name: string
  address?: string
}

export function Letterhead({ company, title, subtitle }: { company: LetterheadCompany; title?: React.ReactNode; subtitle?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <div className="border-b-2 border-neutral-800 pb-3 text-center">
        <div className="text-xl font-bold uppercase tracking-wide">{company.name}</div>
        {company.address && <div className="text-xs text-neutral-600">{company.address}</div>}
      </div>
      {title && (
        <div className="mt-4 text-center">
          <div className="inline-block border-b border-neutral-800 px-2 text-base font-semibold">{title}</div>
          {subtitle && <div className="mt-1 text-xs text-neutral-600">{subtitle}</div>}
        </div>
      )}
    </div>
  )
}

export function Signatures({ labels }: { labels: React.ReactNode[] }) {
  return (
    <div className="mt-16 grid gap-6" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
      {labels.map((label, i) => (
        <div key={i} className="text-center">
          <div className="mx-auto mb-1 w-4/5 border-t border-neutral-700" />
          <div className="text-xs">{label}</div>
        </div>
      ))}
    </div>
  )
}

/** Key/value table used inside letters (salary breakup, personal info…). */
export function InfoTable({ rows, className }: { rows: [React.ReactNode, React.ReactNode][]; className?: string }) {
  return (
    <table className={cn("w-full border-collapse text-[13px]", className)}>
      <tbody>
        {rows.map(([k, v], i) => (
          <tr key={i}>
            <td className="w-[45%] border border-neutral-300 px-2 py-1 align-top">{k}</td>
            <td className="border border-neutral-300 px-2 py-1 align-top">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
