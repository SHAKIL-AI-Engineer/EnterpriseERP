"use client"

import * as React from "react"
import { toast } from "sonner"
import { useAuth } from "@/components/providers/auth-provider"

/**
 * Cosmetic companion to the server-side read-only guard.
 * It disables obvious write actions in the Management module and explains why.
 * The API still rejects every mutation for these roles, so nothing here is the
 * security boundary.
 */
const ACTION_PATTERN =
  /\b(save|create|delete|remove|edit|update|submit|approve|reject|upload|import|process|generate|record|confirm|settle|assign|reset|complete|post|lock|unlock|new)\b/i

function decorate(element: HTMLElement) {
  const label = (element.innerText || element.getAttribute("aria-label") || "").trim()
  if (!label || !ACTION_PATTERN.test(label)) return
  if (element.dataset.readonlyGuarded === "1") return
  if ((element as HTMLButtonElement).disabled) return
  element.dataset.readonlyGuarded = "1"
  if (element.tagName === "BUTTON") {
    ;(element as HTMLButtonElement).disabled = true
  }
  element.setAttribute("aria-disabled", "true")
  element.classList.add("pointer-events-none", "opacity-50")
  element.title = "Read-only access: changes are disabled"
}

function scan(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("button, [role='button']").forEach(decorate)
}

export function ReadOnlyUiGuard() {
  const { isReadOnly } = useAuth()

  React.useEffect(() => {
    if (!isReadOnly || typeof window === "undefined") return

    const notify = () =>
      toast.error("Read-only access", {
        description: "This account can view data but cannot change it.",
      })

    const onBlocked = () => notify()
    window.addEventListener("erp:read-only-blocked", onBlocked)

    scan(document)

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return
          const element = node as HTMLElement
          if (element.matches("button, [role='button']")) decorate(element)
          scan(element)
        })
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })

    const onSubmit = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
      notify()
    }
    document.addEventListener("submit", onSubmit, true)

    return () => {
      window.removeEventListener("erp:read-only-blocked", onBlocked)
      observer.disconnect()
      document.removeEventListener("submit", onSubmit, true)
    }
  }, [isReadOnly])

  return null
}
