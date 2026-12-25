import api from "@/lib/api";

export interface Notification {
  id: string;
  recipientId: string;
  recipientEmail: string;
  recipientPhone: string;
  type: "Email" | "SMS" | "InApp";
  subject: string;
  body: string;
  status: "Pending" | "Sent" | "Failed" | "Read";
  sentAt: string | null;
  errorMessage: string | null;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string | null;
}

export interface SendNotificationRequest {
  recipientId?: string;
  /** Send the same notification to many users (max 1000). */
  recipientIds?: string[];
  recipientEmail?: string;
  recipientPhone?: string;
  type?: "Email" | "SMS" | "InApp";
  subject: string;
  body?: string;
}

export interface NotificationTemplate {
  id: string;
  name: string;
  type: "Email" | "SMS" | "InApp";
  subject: string;
  body: string;
  isActive: boolean;
  createdAt: string;
}

export interface NotificationPageQuery {
  /** Page size, 1–200 (default 30). */
  limit?: number;
  /** Load notifications older than this createdAt (the last item of the previous page). */
  before?: string;
  unreadOnly?: boolean;
}

export const NOTIFICATION_PAGE_SIZE = 30;

/** Turns the service's `{ error }` body into a readable message. */
export function notificationError(err: unknown, fallback: string): string {
  const data = (err as { response?: { status?: number; data?: { error?: string } } })?.response;
  if (data?.data?.error) return data.data.error;
  if (data?.status === 502 || data?.status === 503 || !data) return "The notification service isn't reachable right now.";
  return fallback;
}

// All calls act on the signed-in user's own notifications (the service reads the user from the token).
export const notificationService = {
  async fetchMine(q: NotificationPageQuery = {}): Promise<Notification[]> {
    const res = await api.get<Notification[]>("/notification/me", {
      params: {
        limit: q.limit ?? NOTIFICATION_PAGE_SIZE,
        before: q.before || undefined,
        unread: q.unreadOnly ? "true" : undefined,
      },
    });
    return res.data ?? [];
  },

  async getUnreadCount(): Promise<number> {
    const res = await api.get<{ count: number }>("/notification/me/unread-count");
    return res.data?.count ?? 0;
  },

  async markRead(id: string): Promise<void> {
    await api.put(`/notification/${encodeURIComponent(id)}/read`);
  },

  async markAllRead(): Promise<number> {
    const res = await api.put<{ updated: number }>("/notification/me/read-all");
    return res.data?.updated ?? 0;
  },

  async remove(id: string): Promise<void> {
    await api.delete(`/notification/${encodeURIComponent(id)}`);
  },

  /** Admins only (SuperAdmin, CompanyAdmin, Admin, Hr, HrOfficer, Management). */
  async send(req: SendNotificationRequest): Promise<Notification | { sent: number; items: Notification[] }> {
    const res = await api.post("/notification/send", { ...req, type: req.type ?? "InApp" });
    return res.data;
  },

  async fetchTemplates(): Promise<NotificationTemplate[]> {
    const res = await api.get<NotificationTemplate[]>("/notification/templates");
    return res.data ?? [];
  },

  /** Admins only (SuperAdmin, CompanyAdmin, Admin). */
  async createTemplate(t: Omit<NotificationTemplate, "id" | "createdAt">): Promise<NotificationTemplate> {
    const res = await api.post<NotificationTemplate>("/notification/templates", t);
    return res.data;
  },
};
