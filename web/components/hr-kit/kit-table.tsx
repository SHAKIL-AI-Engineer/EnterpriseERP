"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconPrinter,
  IconSearch,
  IconTable,
  IconX,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { printElement } from "./print"

export interface KitColumn<T> {
  key: string
  header: React.ReactNode
  cell: (row: T, index: number) => React.ReactNode
  /** Plain value used for search and CSV export. */
  value?: (row: T) => string | number | null | undefined
  /** Header used for CSV export when `header` is not a string. */
  exportHeader?: string
  align?: "left" | "right" | "center"
  /** e.g. "hidden md:table-cell" to hide on small screens. */
  className?: string
  /** Footer total cell. */
  total?: (rows: T[]) => React.ReactNode
}

interface KitTableProps<T> {
  title: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
  rows: T[]
  columns: KitColumn<T>[]
  getRowId: (row: T) => string
  loading?: boolean
  pageSize?: number
  /** File name (without extension) for CSV export; omit to hide the button. */
  exportName?: string
  /** Heading printed above the table. */
  printTitle?: React.ReactNode
  printLandscape?: boolean
  searchPlaceholder?: string
  toolbar?: React.ReactNode
  emptyTitle?: string
  emptyHint?: string
  selection?: {
    selected: Set<string>
    onChange: (next: Set<string>) => void
    isSelectable?: (row: T) => boolean
  }
  onRowClick?: (row: T) => void
  rowClassName?: (row: T) => string | undefined
  className?: string
}

function csvCell(value: unknown) {
  const v = value == null ? "" : String(value)
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export function downloadCsv(name: string, header: string[], lines: (string | number | null | undefined)[][]) {
  const body = [header.map(csvCell).join(","), ...lines.map((l) => l.map(csvCell).join(","))].join("\n")
  const blob = new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `${name}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

const alignClass = { left: "text-left", right: "text-right", center: "text-center" } as const

export function KitTable<T>({
  title,
  icon: Icon = IconTable,
  rows,
  columns,
  getRowId,
  loading,
  pageSize = 25,
  exportName,
  printTitle,
  printLandscape,
  searchPlaceholder = "Search…",
  toolbar,
  emptyTitle = "No records",
  emptyHint = "Change the filters to see results.",
  selection,
  onRowClick,
  rowClassName,
  className,
}: KitTableProps<T>) {
  const [search, setSearch] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [printAll, setPrintAll] = React.useState(false)
  const printRef = React.useRef<HTMLDivElement>(null)

  const searchable = columns.filter((c) => c.value)
  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return rows
    return rows.filter((row) => searchable.some((c) => String(c.value!(row) ?? "").toLowerCase().includes(term)))
  }, [rows, search, searchable])

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, pageCount - 1)
  const pageRows = printAll ? filtered : filtered.slice(safePage * pageSize, safePage * pageSize + pageSize)
  const hasTotals = columns.some((c) => c.total)

  const selectable = selection ? filtered.filter((r) => selection.isSelectable?.(r) ?? true) : []
  const allSelected = !!selection && selectable.length > 0 && selectable.every((r) => selection.selected.has(getRowId(r)))
  const someSelected = !!selection && selectable.some((r) => selection.selected.has(getRowId(r)))

  const toggleAll = () => {
    if (!selection) return
    const next = new Set(selection.selected)
    if (allSelected) selectable.forEach((r) => next.delete(getRowId(r)))
    else selectable.forEach((r) => next.add(getRowId(r)))
    selection.onChange(next)
  }

  const toggleRow = (row: T) => {
    if (!selection || !(selection.isSelectable?.(row) ?? true)) return
    const id = getRowId(row)
    const next = new Set(selection.selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    selection.onChange(next)
  }

  const exportCsv = () => {
    if (!exportName) return
    const cols = columns.filter((c) => c.value)
    downloadCsv(
      exportName,
      cols.map((c) => c.exportHeader ?? (typeof c.header === "string" ? c.header : c.key)),
      filtered.map((row) => cols.map((c) => c.value!(row))),
    )
  }

  const print = () => {
    flushSync(() => setPrintAll(true))
    printElement(printRef.current, typeof printTitle === "string" ? printTitle : "Report", printLandscape)
    setPrintAll(false)
  }

  const colSpan = columns.length + (selection ? 1 : 0)

  return (
    <div className={cn("min-w-0 rounded-xl border bg-card", className)}>
      <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">{title}</span>
          <span className="text-xs text-muted-foreground tabular-nums">({filtered.length})</span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {toolbar}
          <div className="relative w-full sm:w-64">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(0)
              }}
              placeholder={searchPlaceholder}
              className="h-9 pl-8 pr-8"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <IconX className="size-4" />
              </button>
            )}
          </div>
          <div className="flex gap-2">
            {printTitle && (
              <Button variant="outline" size="sm" className="h-9 flex-1 sm:flex-none" onClick={print} disabled={!filtered.length}>
                <IconPrinter className="size-4" />
                Print
              </Button>
            )}
            {exportName && (
              <Button variant="outline" size="sm" className="h-9 flex-1 sm:flex-none" onClick={exportCsv} disabled={!filtered.length}>
                <IconDownload className="size-4" />
                Export
              </Button>
            )}
          </div>
        </div>
      </div>

      <div ref={printRef} className="relative overflow-x-auto">
        {printTitle && <div className="print-only hidden pb-3 text-center text-base font-semibold">{printTitle}</div>}
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/30 hover:bg-muted/30">
              {selection && (
                <TableHead className="w-10 pl-4" data-no-print>
                  <Checkbox
                    aria-label="Select all"
                    checked={allSelected ? true : someSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAll}
                    disabled={!selectable.length}
                  />
                </TableHead>
              )}
              {columns.map((c, i) => (
                <TableHead
                  key={c.key}
                  className={cn("whitespace-nowrap", alignClass[c.align ?? "left"], i === 0 && !selection && "pl-4", c.className)}
                >
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && !rows.length ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={colSpan} className="px-4">
                    <Skeleton className="h-7 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : !pageRows.length ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={colSpan} className="py-14 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                    <Icon className="size-8 opacity-40" />
                    <p className="text-sm font-medium text-foreground">{rows.length ? "Nothing matches" : emptyTitle}</p>
                    <p className="text-xs">{rows.length ? "Clear the search to see all records." : emptyHint}</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row, index) => {
                const id = getRowId(row)
                const isSelected = selection?.selected.has(id)
                return (
                  <TableRow
                    key={id}
                    data-state={isSelected ? "selected" : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : selection ? () => toggleRow(row) : undefined}
                    className={cn((onRowClick || selection) && "cursor-pointer", rowClassName?.(row))}
                  >
                    {selection && (
                      <TableCell className="pl-4" data-no-print onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label="Select row"
                          checked={!!isSelected}
                          disabled={!(selection.isSelectable?.(row) ?? true)}
                          onCheckedChange={() => toggleRow(row)}
                        />
                      </TableCell>
                    )}
                    {columns.map((c, i) => (
                      <TableCell
                        key={c.key}
                        className={cn("text-sm", alignClass[c.align ?? "left"], c.align === "right" && "tabular-nums", i === 0 && !selection && "pl-4", c.className)}
                      >
                        {c.cell(row, (printAll ? 0 : safePage * pageSize) + index)}
                      </TableCell>
                    ))}
                  </TableRow>
                )
              })
            )}
          </TableBody>
          {hasTotals && filtered.length > 0 && (
            <TableFooter>
              <TableRow className="bg-muted/40 font-semibold hover:bg-muted/40">
                {selection && <TableCell data-no-print />}
                {columns.map((c, i) => (
                  <TableCell
                    key={c.key}
                    className={cn("text-sm tabular-nums", alignClass[c.align ?? "left"], i === 0 && !selection && "pl-4", c.className)}
                  >
                    {c.total ? c.total(filtered) : i === 0 ? "Total" : ""}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>

      {filtered.length > pageSize && (
        <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {safePage * pageSize + 1}–{Math.min((safePage + 1) * pageSize, filtered.length)} of {filtered.length}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" className="size-8" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label="Previous page">
              <IconChevronLeft className="size-4" />
            </Button>
            <span className="px-2 tabular-nums">
              {safePage + 1} / {pageCount}
            </span>
            <Button
              variant="outline"
              size="icon"
              className="size-8"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage(safePage + 1)}
              aria-label="Next page"
            >
              <IconChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Serial, employee and department columns shared by the reports. */
export function employeeColumns<T>(
  get: (row: T) => { employeeId: string; nameEn: string; designation: string; department: string; section: string; cardNo: number },
  opts: { section?: boolean } = {},
): KitColumn<T>[] {
  const cols: KitColumn<T>[] = [
    { key: "sl", header: "#", cell: (_, i) => i + 1, className: "w-10 text-muted-foreground" },
    {
      key: "employee",
      header: "Employee",
      exportHeader: "Employee",
      cell: (r) => {
        const e = get(r)
        return (
          <div className="flex min-w-[160px] flex-col">
            <span className="text-sm font-medium">{e.nameEn}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {e.employeeId} · Card {e.cardNo} · {e.designation}
            </span>
          </div>
        )
      },
      value: (r) => `${get(r).employeeId} ${get(r).nameEn}`,
    },
    {
      key: "department",
      header: "Department",
      cell: (r) => get(r).department,
      value: (r) => get(r).department,
      className: "hidden md:table-cell",
    },
  ]
  if (opts.section) {
    cols.push({ key: "section", header: "Section", cell: (r) => get(r).section, value: (r) => get(r).section, className: "hidden lg:table-cell" })
  }
  return cols
}
