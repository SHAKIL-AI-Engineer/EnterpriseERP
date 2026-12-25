package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"notificationservice/internal/middleware"
	"notificationservice/internal/sse"
)

// HeartbeatInterval keeps idle streams alive through proxies (YARP, IIS, nginx) that close silent connections.
var HeartbeatInterval = 25 * time.Second

// StreamHandler handles SSE connections for real-time notification delivery.
type StreamHandler struct {
	hub *sse.Hub
}

func NewStreamHandler(hub *sse.Hub) *StreamHandler {
	return &StreamHandler{hub: hub}
}

// GET /api/v1/notification/me/stream
func (h *StreamHandler) StreamMine(c *gin.Context) {
	h.stream(c, middleware.UserID(c))
}

// GET /api/v1/notification/stream/:recipientId  (kept for older clients; own stream only)
func (h *StreamHandler) Stream(c *gin.Context) {
	id, err := uuid.Parse(c.Param("recipientId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid recipientId"})
		return
	}
	if id != middleware.UserID(c) {
		c.JSON(http.StatusForbidden, gin.H{"error": "you can only stream your own notifications"})
		return
	}
	h.stream(c, id)
}

func (h *StreamHandler) stream(c *gin.Context, recipient uuid.UUID) {
	key := recipient.String()
	ch := h.hub.Subscribe(key)
	defer h.hub.Unsubscribe(key, ch)

	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache, no-transform")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.Header().Set("X-Accel-Buffering", "no")
	c.Writer.WriteHeader(http.StatusOK)

	// Tell the client how long to wait before reconnecting, and that the stream is live.
	fmt.Fprintf(c.Writer, "retry: 5000\n: connected\n\n")
	c.Writer.Flush()

	heartbeat := time.NewTicker(HeartbeatInterval)
	defer heartbeat.Stop()

	for {
		select {
		case n, ok := <-ch:
			if !ok {
				return // dropped by the hub (too many streams for this user)
			}
			data, err := json.Marshal(n)
			if err != nil {
				continue
			}
			if _, err := fmt.Fprintf(c.Writer, "id: %s\nevent: notification\ndata: %s\n\n", n.ID, data); err != nil {
				return
			}
			c.Writer.Flush()
		case <-heartbeat.C:
			if _, err := fmt.Fprintf(c.Writer, ": ping\n\n"); err != nil {
				return
			}
			c.Writer.Flush()
		case <-c.Request.Context().Done():
			return
		}
	}
}
