"use client"

import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { IconAlertCircle, IconRefresh } from "@tabler/icons-react"
import Link from "next/link"

/** The page's code could not be downloaded, usually because the web server was restarted or updated. */
function isMissingCode(error: Error) {
    return error.name === "ChunkLoadError" || /Loading (CSS )?chunk .* failed|dynamically imported module|Failed to load chunk/i.test(error.message)
}

const RELOADED_AT = "erp:reloaded-for-missing-code"

export default function Error({
    error,
    reset,
}: {
    error: Error & { digest?: string }
    reset: () => void
}) {
    useEffect(() => {
        // Log the error to an error reporting service
        console.error(error)
        if (!isMissingCode(error)) return
        // Trying again in place fails again: only a reload fetches the current code. Once a minute at most, so it cannot loop.
        try {
            if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < 60_000) return
            sessionStorage.setItem(RELOADED_AT, String(Date.now()))
        } catch {
            return
        }
        window.location.reload()
    }, [error])

    return (
        <div className="flex flex-col items-center justify-center min-h-[80vh] px-4 text-center">
            <div className="mb-8 p-4 bg-destructive/10 rounded-full">
                <IconAlertCircle className="size-16 text-destructive" />
            </div>

            <h2 className="text-3xl font-bold tracking-tight mb-2">Something went wrong!</h2>
            <p className="text-muted-foreground max-w-md mb-8">
                {isMissingCode(error)
                    ? "This page could not be loaded because the web server was restarted or updated. Check that it is running, then try again."
                    : "An unexpected error occurred while showing this page."}
                {process.env.NODE_ENV === "development" && (
                    <span className="block mt-2 text-xs font-mono break-words">{error.message}</span>
                )}
                {error.digest && (
                    <span className="block mt-2 text-xs font-mono text-muted-foreground/60">
                        Error ID: {error.digest}
                    </span>
                )}
            </p>

            <div className="flex gap-4">
                <Button onClick={() => (isMissingCode(error) ? window.location.reload() : reset())} size="lg" className="rounded-full px-8 gap-2">
                    <IconRefresh className="size-4" />
                    Try Again
                </Button>
                <Button variant="outline" size="lg" className="rounded-full px-8" asChild>
                    <Link href="/">Go to Dashboard</Link>
                </Button>
            </div>
        </div>
    )
}
