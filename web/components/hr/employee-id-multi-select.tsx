"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { IconSearch, IconX } from "@tabler/icons-react"
import { cn } from "@/lib/utils"
import { employeeService, type EmployeeSimple } from "@/lib/services/employee"

type Props = {
    id?: string
    value: string[]
    onChange: (ids: string[]) => void
    companyId?: number
    /** Only suggest employees with this status; "All" or empty suggests every employee. */
    status?: string
    placeholder?: string
    onEnter?: () => void
    className?: string
}

/** Splits typed or pasted text ("PIN001, PIN002 PIN003") into IDs. */
function splitIds(text: string): string[] {
    return text
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
}

/**
 * Pick several Employee IDs: search by ID or name and click a result, or type / paste IDs
 * and press Enter or comma. Selected IDs show as removable chips.
 */
export function EmployeeIdMultiSelect({ id, value, onChange, companyId, status, placeholder = "Type Employee ID or name...", onEnter, className }: Props) {
    const [text, setText] = React.useState("")
    const [open, setOpen] = React.useState(false)
    const [results, setResults] = React.useState<EmployeeSimple[]>([])
    const [loading, setLoading] = React.useState(false)
    const [active, setActive] = React.useState(0)
    const boxRef = React.useRef<HTMLDivElement>(null)
    const inputRef = React.useRef<HTMLInputElement>(null)
    const listRef = React.useRef<HTMLDivElement>(null)
    // The list is rendered in a portal (fixed position) so a card with overflow-hidden can't clip it.
    const [rect, setRect] = React.useState<{ top: number; left: number; width: number } | null>(null)

    const selected = React.useMemo(() => new Set(value.map((v) => v.toUpperCase())), [value])

    const add = React.useCallback(
        (ids: string[]) => {
            const next = [...value]
            const seen = new Set(value.map((v) => v.toUpperCase()))
            for (const raw of ids) {
                const key = raw.toUpperCase()
                if (!seen.has(key)) {
                    seen.add(key)
                    next.push(raw)
                }
            }
            if (next.length !== value.length) onChange(next)
        },
        [value, onChange],
    )

    const remove = (idToRemove: string) => onChange(value.filter((v) => v !== idToRemove))

    // Debounced search by ID or name.
    React.useEffect(() => {
        const term = text.trim()
        if (term.length < 2) {
            setResults([])
            return
        }
        let cancelled = false
        setLoading(true)
        const timer = setTimeout(async () => {
            try {
                const rows = await employeeService.getEmployeesSimple({
                    searchTerm: term,
                    companyId,
                    status: status && status !== "All" ? status : undefined,
                })
                if (!cancelled) {
                    setResults(rows)
                    setActive(0)
                }
            } catch {
                if (!cancelled) setResults([])
            } finally {
                if (!cancelled) setLoading(false)
            }
        }, 250)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [text, companyId, status])

    // Close the list on outside click.
    React.useEffect(() => {
        const onDown = (e: MouseEvent) => {
            const target = e.target as Node
            if (boxRef.current?.contains(target) || listRef.current?.contains(target)) return
            setOpen(false)
        }
        document.addEventListener("mousedown", onDown)
        return () => document.removeEventListener("mousedown", onDown)
    }, [])

    const showList = open && text.trim().length >= 2

    React.useLayoutEffect(() => {
        if (!showList) return
        const place = () => {
            const r = boxRef.current?.getBoundingClientRect()
            if (r) setRect({ top: r.bottom + 4, left: r.left, width: r.width })
        }
        place()
        window.addEventListener("scroll", place, true)
        window.addEventListener("resize", place)
        return () => {
            window.removeEventListener("scroll", place, true)
            window.removeEventListener("resize", place)
        }
    }, [showList, value.length])

    const options = results.filter((r) => r.employeeId && !selected.has(r.employeeId.toUpperCase()))

    const pick = (employeeId: string) => {
        add([employeeId])
        setText("")
        setResults([])
        inputRef.current?.focus()
    }

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown" && options.length) {
            e.preventDefault()
            setOpen(true)
            setActive((i) => Math.min(i + 1, options.length - 1))
        } else if (e.key === "ArrowUp" && options.length) {
            e.preventDefault()
            setActive((i) => Math.max(i - 1, 0))
        } else if (e.key === "Enter") {
            e.preventDefault()
            if (open && options[active] && text.trim()) {
                pick(options[active].employeeId)
            } else if (text.trim()) {
                add(splitIds(text))
                setText("")
            } else {
                onEnter?.()
            }
        } else if (e.key === "," || e.key === ";") {
            if (text.trim()) {
                e.preventDefault()
                add(splitIds(text))
                setText("")
            }
        } else if (e.key === "Backspace" && !text && value.length) {
            remove(value[value.length - 1])
        } else if (e.key === "Escape") {
            setOpen(false)
        }
    }

    const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
        const pasted = e.clipboardData.getData("text")
        const ids = splitIds(pasted)
        if (ids.length > 1) {
            e.preventDefault()
            add(ids)
        }
    }

    return (
        <div ref={boxRef} className={cn("relative", className)}>
            <div
                className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border bg-background px-2 py-1 text-sm shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
                onClick={() => inputRef.current?.focus()}
            >
                <IconSearch className="size-3.5 shrink-0 text-muted-foreground" />
                {value.map((v) => (
                    <span key={v} className="inline-flex items-center gap-0.5 rounded bg-primary/10 py-0.5 pr-0.5 pl-1.5 text-xs font-medium text-primary">
                        {v}
                        <button
                            type="button"
                            aria-label={`Remove ${v}`}
                            className="rounded p-0.5 hover:bg-primary/20"
                            onClick={(e) => {
                                e.stopPropagation()
                                remove(v)
                            }}
                        >
                            <IconX className="size-3" />
                        </button>
                    </span>
                ))}
                <input
                    id={id}
                    ref={inputRef}
                    value={text}
                    placeholder={value.length ? "" : placeholder}
                    className="h-6 min-w-24 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
                    onChange={(e) => {
                        setText(e.target.value)
                        setOpen(true)
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={onKeyDown}
                    onPaste={onPaste}
                    autoComplete="off"
                />
                {value.length > 0 && (
                    <button
                        type="button"
                        aria-label="Clear all"
                        className="ml-auto rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={(e) => {
                            e.stopPropagation()
                            onChange([])
                        }}
                    >
                        <IconX className="size-3.5" />
                    </button>
                )}
            </div>

            {showList && rect && createPortal(
                <div
                    ref={listRef}
                    style={{ position: "fixed", top: rect.top, left: rect.left, width: rect.width }}
                    className="z-[100] max-h-64 overflow-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
                >
                    {loading && !options.length ? (
                        <p className="px-2 py-1.5 text-muted-foreground">Searching...</p>
                    ) : options.length ? (
                        options.map((o, i) => (
                            <button
                                key={o.entityId ?? o.employeeId}
                                type="button"
                                className={cn(
                                    "flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left",
                                    i === active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                                )}
                                onMouseEnter={() => setActive(i)}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => pick(o.employeeId)}
                            >
                                <span className="font-medium tabular-nums">{o.employeeId}</span>
                                <span className="truncate text-xs text-muted-foreground">{o.fullNameEn}</span>
                            </button>
                        ))
                    ) : (
                        <p className="px-2 py-1.5 text-muted-foreground">No match. Press Enter to add &quot;{text.trim()}&quot;.</p>
                    )}
                </div>,
                document.body,
            )}
        </div>
    )
}
