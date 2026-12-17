"use client"

import * as React from "react"
import { IconMoon, IconSun } from "@tabler/icons-react"
import { useTheme } from "@/components/theme-provider"

import { Button } from "@/components/ui/button"

export function ModeToggle() {
    // Toggle what is on screen: with the "system" theme the stored value is "system", not light or dark.
    const { resolvedTheme, setTheme } = useTheme()
    const next = resolvedTheme === "dark" ? "light" : "dark"

    return (
        <Button 
            variant="ghost" 
            size="icon" 
            className="size-9"
            onClick={() => setTheme(next)}
            title={`Switch to ${next} mode`}
        >
            <IconSun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <IconMoon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            <span className="sr-only">{`Switch to ${next} mode`}</span>
        </Button>
    )
}
