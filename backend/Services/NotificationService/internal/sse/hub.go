package sse

import (
	"sync"

	"notificationservice/internal/models"
)

// MaxStreamsPerRecipient caps open streams per user (many tabs); the oldest is dropped beyond it.
const MaxStreamsPerRecipient = 10

// Hub manages SSE client subscriptions keyed by recipient id.
//
// Broadcast sends while holding the read lock, and Unsubscribe closes a channel only under the write lock,
// so a send can never hit a closed channel. Sends are non-blocking, so holding the lock is cheap.
type Hub struct {
	mu      sync.RWMutex
	clients map[string][]chan models.Notification
}

func NewHub() *Hub { return &Hub{clients: make(map[string][]chan models.Notification)} }

var Default = NewHub()

func (h *Hub) Subscribe(recipientID string) chan models.Notification {
	ch := make(chan models.Notification, 16)
	h.mu.Lock()
	list := append(h.clients[recipientID], ch)
	if len(list) > MaxStreamsPerRecipient {
		close(list[0])
		list = list[1:]
	}
	h.clients[recipientID] = list
	h.mu.Unlock()
	return ch
}

// Unsubscribe removes and closes ch. It is safe to call for a channel the hub already dropped.
func (h *Hub) Unsubscribe(recipientID string, ch chan models.Notification) {
	h.mu.Lock()
	defer h.mu.Unlock()
	list := h.clients[recipientID]
	for i, c := range list {
		if c == ch {
			h.clients[recipientID] = append(list[:i:i], list[i+1:]...)
			close(ch)
			break
		}
	}
	if len(h.clients[recipientID]) == 0 {
		delete(h.clients, recipientID)
	}
}

// Broadcast sends n to every stream of its recipient; a stream whose buffer is full misses it.
func (h *Hub) Broadcast(n models.Notification) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, ch := range h.clients[n.RecipientId.String()] {
		select {
		case ch <- n:
		default:
		}
	}
}

// Count returns the number of open streams for a recipient.
func (h *Hub) Count(recipientID string) int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients[recipientID])
}
