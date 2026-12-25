"use client";

import { useEffect, useRef } from "react";
import { getPublicApiBaseUrl } from "@/lib/api-base";
import type { Notification } from "@/lib/services/notificationService";

interface UseNotificationStreamOptions {
  /** The signed-in user; the stream itself always follows the token's user. */
  recipientId: string | null;
  onNotification: (n: Notification) => void;
  enabled?: boolean;
}

function parseSseChunk(buffer: string): { events: Notification[]; remainder: string } {
  const events: Notification[] = [];
  const parts = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const remainder = parts.pop() ?? "";
  for (const block of parts) {
    const data = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) continue; // comment, retry or heartbeat
    try {
      events.push(JSON.parse(data) as Notification);
    } catch {
      /* ignore malformed */
    }
  }
  return { events, remainder };
}

const MIN_DELAY = 2_000;
const MAX_DELAY = 60_000;

/**
 * Live notifications from the Go NotificationService over Server-Sent Events.
 * Uses fetch with the Authorization header (EventSource can't send headers). Reconnects with back-off when the
 * stream drops, the service restarts or the token is refreshed; stops only on unmount.
 */
export function useNotificationStream({ recipientId, onNotification, enabled = true }: UseNotificationStreamOptions) {
  const onNotifRef = useRef(onNotification);
  useEffect(() => {
    onNotifRef.current = onNotification;
  }, [onNotification]);

  useEffect(() => {
    if (!recipientId || !enabled || typeof window === "undefined") return;

    let stopped = false;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delay = MIN_DELAY;

    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(run, delay + Math.random() * 1000);
      delay = Math.min(delay * 2, MAX_DELAY);
    };

    const run = async () => {
      if (stopped) return;
      const token = localStorage.getItem("token");
      if (!token) return;

      const ctrl = new AbortController();
      controller = ctrl;
      const base = getPublicApiBaseUrl().replace(/\/api\/v1\/?$/, "");
      try {
        const res = await fetch(`${base}/api/v1/notification/me/stream`, {
          headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
          signal: ctrl.signal,
          credentials: "include",
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          // The access token expired (the API client refreshes it) or access was revoked: retry slowly.
          delay = Math.max(delay, 30_000);
          schedule();
          return;
        }
        if (!res.ok || !res.body) {
          schedule();
          return;
        }

        delay = MIN_DELAY; // connected
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, remainder } = parseSseChunk(buffer);
          buffer = remainder;
          for (const n of events) onNotifRef.current(n);
        }
        if (!ctrl.signal.aborted) schedule(); // server closed the stream (restart, proxy timeout)
      } catch {
        // An abort is ours (unmount or reconnect), so only real failures retry.
        if (!stopped && !ctrl.signal.aborted) schedule();
      }
    };

    // Reconnect promptly when the tab comes back online.
    const onOnline = () => {
      if (timer) clearTimeout(timer);
      delay = MIN_DELAY;
      controller?.abort();
      void run();
    };
    window.addEventListener("online", onOnline);
    void run();

    return () => {
      stopped = true;
      window.removeEventListener("online", onOnline);
      if (timer) clearTimeout(timer);
      controller?.abort();
    };
  }, [recipientId, enabled]);
}
