"use client"

import * as React from "react"
import { toBanglaBijoy } from "@/lib/bangla"
import { cn } from "@/lib/utils"
import { fmtDate, money } from "./kit-ui"

/** Unicode Bangla literal → Bijoy, for use inside a `.font-sutonny` block. */
export const b = (text: string) => toBanglaBijoy(text)

/** Latin text (IDs, English names) inside a Bangla block. */
export function En({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-sans text-[13px]", className)}>{children}</span>
}

/** Date in a Bangla block: digits render as Bangla digits in SutonnyMJ. */
export const bnDate = (iso?: string | null) => (iso ? fmtDate(iso, "dd.MM.yyyy") : "")

/** Amount in a Bangla block. */
export const bnMoney = (value: number) => money(value)

/** A Bangla block: SutonnyMJ at the project's 20px size. */
export function BnBlock({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("font-sutonny", className)}>{children}</div>
}

export function LetterMeta({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>{left}</div>
      <div className="text-right">{right}</div>
    </div>
  )
}
