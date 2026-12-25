import { IconArrowRight } from "@tabler/icons-react"
import type { PlacementChange } from "@/lib/services/transfer"

/** "Section  Sewing A → Cutting A", one line per field that changed. */
export function PlacementChanges({ changes, empty = "—" }: { changes: PlacementChange[]; empty?: string }) {
  if (changes.length === 0) return <span className="text-sm text-muted-foreground">{empty}</span>
  return (
    <dl className="grid gap-1 text-sm">
      {changes.map((c) => (
        <div key={c.label} className="flex flex-wrap items-baseline gap-x-2">
          <dt className="w-20 shrink-0 text-xs text-muted-foreground">{c.label}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <span className="text-muted-foreground">{c.from || "None"}</span>
            <IconArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-label="to" />
            <span className="font-medium">{c.to || "None"}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
