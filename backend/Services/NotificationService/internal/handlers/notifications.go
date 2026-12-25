package handlers

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"notificationservice/internal/middleware"
	"notificationservice/internal/models"
	"notificationservice/internal/repository"
	"notificationservice/internal/sse"
)

// SenderRoles may send notifications to other users (services call with an admin's token).
var SenderRoles = []string{"SuperAdmin", "CompanyAdmin", "Admin", "Hr", "HrOfficer", "HR Officer", "Management"}

const (
	maxSubject = 500
	maxBody    = 4000
	maxBatch   = 1000
)

type NotificationHandler struct {
	repo repository.Store
	hub  *sse.Hub
}

func NewNotificationHandler(repo repository.Store, hub *sse.Hub) *NotificationHandler {
	return &NotificationHandler{repo: repo, hub: hub}
}

// POST /api/v1/notification/send  — one recipient, or many via recipientIds.
func (h *NotificationHandler) Send(c *gin.Context) {
	var req models.SendNotificationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	recipients, msg := normalizeSend(&req)
	if msg != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}

	sender := middleware.UserID(c)
	created := make([]models.Notification, 0, len(recipients))
	for _, rid := range recipients {
		n := models.Notification{
			RecipientId:    rid,
			RecipientEmail: req.RecipientEmail,
			RecipientPhone: req.RecipientPhone,
			Type:           req.Type,
			Subject:        req.Subject,
			Body:           req.Body,
			CreatedBy:      &sender,
		}
		if err := h.repo.Create(&n); err != nil {
			log.Printf("send notification: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save notification"})
			return
		}
		if n.Type == models.TypeInApp {
			h.hub.Broadcast(n)
		}
		created = append(created, n)
	}

	if len(created) == 1 && len(req.RecipientIds) == 0 {
		c.JSON(http.StatusOK, created[0])
		return
	}
	c.JSON(http.StatusOK, gin.H{"sent": len(created), "items": created})
}

// normalizeSend trims and validates the request and returns the distinct recipients, or an error message.
func normalizeSend(req *models.SendNotificationRequest) ([]uuid.UUID, string) {
	req.Subject = strings.TrimSpace(req.Subject)
	req.Body = strings.TrimSpace(req.Body)
	req.RecipientEmail = strings.TrimSpace(req.RecipientEmail)
	req.RecipientPhone = strings.TrimSpace(req.RecipientPhone)
	switch strings.ToLower(strings.TrimSpace(req.Type)) {
	case "", "inapp":
		req.Type = models.TypeInApp
	case "email":
		req.Type = models.TypeEmail
	case "sms":
		req.Type = models.TypeSMS
	default:
		return nil, "type must be InApp, Email or SMS"
	}
	if req.Subject == "" {
		return nil, "subject is required"
	}
	if utf8.RuneCountInString(req.Subject) > maxSubject {
		return nil, "subject is too long (max 500 characters)"
	}
	if utf8.RuneCountInString(req.Body) > maxBody {
		return nil, "body is too long (max 4000 characters)"
	}
	if len(req.RecipientEmail) > 255 || len(req.RecipientPhone) > 50 {
		return nil, "recipient email or phone is too long"
	}

	seen := map[uuid.UUID]struct{}{}
	var out []uuid.UUID
	for _, id := range append([]uuid.UUID{req.RecipientId}, req.RecipientIds...) {
		if id == uuid.Nil {
			continue
		}
		if _, dup := seen[id]; !dup {
			seen[id] = struct{}{}
			out = append(out, id)
		}
	}
	if len(out) == 0 {
		return nil, "recipientId is required"
	}
	if len(out) > maxBatch {
		return nil, "send to at most 1000 recipients at a time"
	}
	return out, ""
}

// GET /api/v1/notification/me?limit=30&before=<createdAt>&unread=true
func (h *NotificationHandler) ListMine(c *gin.Context) {
	h.list(c, middleware.UserID(c))
}

// GET /api/v1/notification/recipient/:recipientId  (kept for older clients; own notifications only)
func (h *NotificationHandler) ListByRecipient(c *gin.Context) {
	id, ok := h.ownRecipient(c)
	if !ok {
		return
	}
	h.list(c, id)
}

func (h *NotificationHandler) list(c *gin.Context, recipient uuid.UUID) {
	q := repository.ListQuery{RecipientID: recipient, UnreadOnly: c.Query("unread") == "true"}
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid limit"})
			return
		}
		q.Limit = n
	}
	if v := c.Query("before"); v != "" {
		t, err := parseTime(v)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid before"})
			return
		}
		q.Before = &t
	}
	list, err := h.repo.List(q)
	if err != nil {
		log.Printf("list notifications: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch notifications"})
		return
	}
	c.JSON(http.StatusOK, list)
}

// GET /api/v1/notification/me/unread-count
func (h *NotificationHandler) UnreadCountMine(c *gin.Context) {
	h.unreadCount(c, middleware.UserID(c))
}

// GET /api/v1/notification/unread-count/:recipientId  (kept for older clients; own count only)
func (h *NotificationHandler) UnreadCount(c *gin.Context) {
	id, ok := h.ownRecipient(c)
	if !ok {
		return
	}
	h.unreadCount(c, id)
}

func (h *NotificationHandler) unreadCount(c *gin.Context, recipient uuid.UUID) {
	count, err := h.repo.UnreadCount(recipient)
	if err != nil {
		log.Printf("unread count: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"count": count})
}

// PUT /api/v1/notification/:id/read
func (h *NotificationHandler) MarkRead(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}
	if err := h.repo.MarkRead(middleware.UserID(c), id); err != nil {
		h.writeError(c, err, "failed to update notification")
		return
	}
	c.Status(http.StatusNoContent)
}

// PUT /api/v1/notification/me/read-all
func (h *NotificationHandler) MarkAllRead(c *gin.Context) {
	n, err := h.repo.MarkAllRead(middleware.UserID(c))
	if err != nil {
		h.writeError(c, err, "failed to update notifications")
		return
	}
	c.JSON(http.StatusOK, gin.H{"updated": n})
}

// DELETE /api/v1/notification/:id
func (h *NotificationHandler) Delete(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}
	me := middleware.UserID(c)
	if err := h.repo.Delete(me, id, me); err != nil {
		h.writeError(c, err, "failed to delete notification")
		return
	}
	c.Status(http.StatusNoContent)
}

// ownRecipient parses :recipientId and allows it only when it is the signed-in user.
func (h *NotificationHandler) ownRecipient(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("recipientId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid recipientId"})
		return uuid.Nil, false
	}
	if id != middleware.UserID(c) {
		c.JSON(http.StatusForbidden, gin.H{"error": "you can only see your own notifications"})
		return uuid.Nil, false
	}
	return id, true
}

func (h *NotificationHandler) writeError(c *gin.Context, err error, msg string) {
	if errors.Is(err, repository.ErrNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"error": "notification not found"})
		return
	}
	log.Printf("%s: %v", msg, err)
	c.JSON(http.StatusInternalServerError, gin.H{"error": msg})
}

func parseTime(v string) (time.Time, error) {
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.999999999", "2006-01-02T15:04:05"} {
		if t, err := time.Parse(layout, v); err == nil {
			return t, nil
		}
	}
	return time.Time{}, errors.New("bad time")
}
