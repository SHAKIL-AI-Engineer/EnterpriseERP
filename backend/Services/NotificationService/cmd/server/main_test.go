package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"notificationservice/internal/handlers"
	"notificationservice/internal/middleware"
	"notificationservice/internal/models"
	"notificationservice/internal/repository"
	"notificationservice/internal/sse"
)

const (
	testKey      = "test-signing-key-that-is-long-enough-1234567890"
	testIssuer   = "AuthService"
	testAudience = "Erp.Platform"
)

// fakeStore keeps notifications in memory.
type fakeStore struct {
	mu   sync.Mutex
	rows []models.Notification
}

func (f *fakeStore) Create(n *models.Notification) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	n.ID = uuid.New()
	n.Status = models.StatusSent
	n.CreatedAt = time.Now()
	f.rows = append(f.rows, *n)
	return nil
}

func (f *fakeStore) List(q repository.ListQuery) ([]models.Notification, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := []models.Notification{}
	for _, r := range f.rows {
		if r.RecipientId == q.RecipientID && !r.IsDeleted && (!q.UnreadOnly || r.Status != models.StatusRead) {
			out = append(out, r)
		}
	}
	if l := repository.ClampLimit(q.Limit); len(out) > l {
		out = out[:l]
	}
	return out, nil
}

func (f *fakeStore) UnreadCount(id uuid.UUID) (int64, error) {
	l, _ := f.List(repository.ListQuery{RecipientID: id, UnreadOnly: true, Limit: repository.MaxPageSize})
	return int64(len(l)), nil
}

func (f *fakeStore) find(recipient, id uuid.UUID) *models.Notification {
	for i := range f.rows {
		if f.rows[i].ID == id && f.rows[i].RecipientId == recipient && !f.rows[i].IsDeleted {
			return &f.rows[i]
		}
	}
	return nil
}

func (f *fakeStore) MarkRead(recipient, id uuid.UUID) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := f.find(recipient, id)
	if n == nil {
		return repository.ErrNotFound
	}
	n.Status = models.StatusRead
	return nil
}

func (f *fakeStore) MarkAllRead(recipient uuid.UUID) (int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var n int64
	for i := range f.rows {
		if f.rows[i].RecipientId == recipient && f.rows[i].Status != models.StatusRead {
			f.rows[i].Status = models.StatusRead
			n++
		}
	}
	return n, nil
}

func (f *fakeStore) Delete(recipient, id, _ uuid.UUID) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := f.find(recipient, id)
	if n == nil {
		return repository.ErrNotFound
	}
	n.IsDeleted = true
	return nil
}

func newServer(store repository.Store) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	hub := sse.NewHub()
	v1 := r.Group("/api/v1/notification", middleware.JWTAuth(testKey, testIssuer, testAudience))
	registerRoutes(v1, handlers.NewNotificationHandler(store, hub), handlers.NewStreamHandler(hub), handlers.NewTemplateHandler(nil))
	return r
}

func token(t *testing.T, sub uuid.UUID, mutate func(jwt.MapClaims), method jwt.SigningMethod) string {
	t.Helper()
	claims := jwt.MapClaims{
		"sub": sub.String(), "iss": testIssuer, "aud": testAudience,
		"exp": time.Now().Add(10 * time.Minute).Unix(), "nbf": time.Now().Add(-time.Minute).Unix(),
	}
	if mutate != nil {
		mutate(claims)
	}
	if method == nil {
		method = jwt.SigningMethodHS256
	}
	s, err := jwt.NewWithClaims(method, claims).SignedString([]byte(testKey))
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func do(r *gin.Engine, method, path, tok, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestTokensAreValidatedStrictly(t *testing.T) {
	r := newServer(&fakeStore{})
	me := uuid.New()
	cases := []struct {
		name string
		tok  string
		want int
	}{
		{"valid", token(t, me, nil, nil), http.StatusOK},
		{"missing", "", http.StatusUnauthorized},
		{"pending 2FA token", token(t, me, func(c jwt.MapClaims) { c["amr"] = "pending2fa" }, nil), http.StatusUnauthorized},
		{"expired", token(t, me, func(c jwt.MapClaims) { c["exp"] = time.Now().Add(-time.Hour).Unix() }, nil), http.StatusUnauthorized},
		{"no expiry", token(t, me, func(c jwt.MapClaims) { delete(c, "exp") }, nil), http.StatusUnauthorized},
		{"wrong audience", token(t, me, func(c jwt.MapClaims) { c["aud"] = "other" }, nil), http.StatusUnauthorized},
		{"HS512 not allowed", token(t, me, nil, jwt.SigningMethodHS512), http.StatusUnauthorized},
		{"sub not a user id", token(t, me, func(c jwt.MapClaims) { c["sub"] = "svc" }, nil), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		if w := do(r, http.MethodGet, "/api/v1/notification/me", tc.tok, ""); w.Code != tc.want {
			t.Errorf("%s: got %d, want %d (%s)", tc.name, w.Code, tc.want, w.Body.String())
		}
	}
	// Query-string tokens are accepted only for the stream.
	if w := do(r, http.MethodGet, "/api/v1/notification/me?access_token="+token(t, me, nil, nil), "", ""); w.Code != http.StatusUnauthorized {
		t.Errorf("query token on a non-stream route: got %d", w.Code)
	}
}

func TestUsersOnlyReachTheirOwnNotifications(t *testing.T) {
	store := &fakeStore{}
	r := newServer(store)
	alice, bob := uuid.New(), uuid.New()
	admin := token(t, uuid.New(), func(c jwt.MapClaims) { c[`http://schemas.microsoft.com/ws/2008/06/identity/claims/role`] = []any{"Hr"} }, nil)

	w := do(r, http.MethodPost, "/api/v1/notification/send", admin, `{"recipientIds":["`+alice.String()+`","`+bob.String()+`","`+alice.String()+`"],"subject":" Payslip ready ","type":"inapp"}`)
	if w.Code != http.StatusOK {
		t.Fatalf("send: %d %s", w.Code, w.Body.String())
	}
	var sent struct{ Sent int }
	_ = json.Unmarshal(w.Body.Bytes(), &sent)
	if sent.Sent != 2 || store.rows[0].Subject != "Payslip ready" || store.rows[0].Type != models.TypeInApp {
		t.Fatalf("send should dedupe, trim and normalise: %+v", store.rows)
	}
	bobsID := store.rows[1].ID
	if store.rows[1].RecipientId != bob {
		bobsID = store.rows[0].ID
	}

	aliceTok := token(t, alice, nil, nil)
	if w := do(r, http.MethodGet, "/api/v1/notification/recipient/"+bob.String(), aliceTok, ""); w.Code != http.StatusForbidden {
		t.Errorf("reading another user's list: got %d", w.Code)
	}
	if w := do(r, http.MethodGet, "/api/v1/notification/stream/"+bob.String(), aliceTok, ""); w.Code != http.StatusForbidden {
		t.Errorf("streaming another user's notifications: got %d", w.Code)
	}
	if w := do(r, http.MethodPut, "/api/v1/notification/"+bobsID.String()+"/read", aliceTok, ""); w.Code != http.StatusNotFound {
		t.Errorf("marking another user's notification read: got %d", w.Code)
	}
	if w := do(r, http.MethodDelete, "/api/v1/notification/"+bobsID.String(), aliceTok, ""); w.Code != http.StatusNotFound {
		t.Errorf("deleting another user's notification: got %d", w.Code)
	}

	w = do(r, http.MethodGet, "/api/v1/notification/me", aliceTok, "")
	var mine []models.Notification
	_ = json.Unmarshal(w.Body.Bytes(), &mine)
	if len(mine) != 1 || mine[0].RecipientId != alice {
		t.Fatalf("own list: %s", w.Body.String())
	}
	if w := do(r, http.MethodGet, "/api/v1/notification/recipient/"+alice.String(), aliceTok, ""); w.Code != http.StatusOK {
		t.Errorf("old own-list path: got %d", w.Code)
	}

	if w := do(r, http.MethodPut, "/api/v1/notification/me/read-all", aliceTok, ""); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"updated":1`) {
		t.Errorf("read-all: %d %s", w.Code, w.Body.String())
	}
	if w := do(r, http.MethodGet, "/api/v1/notification/me/unread-count", aliceTok, ""); !strings.Contains(w.Body.String(), `"count":0`) {
		t.Errorf("unread after read-all: %s", w.Body.String())
	}
	if w := do(r, http.MethodGet, "/api/v1/notification/unread-count/"+bob.String(), token(t, bob, nil, nil), ""); !strings.Contains(w.Body.String(), `"count":1`) {
		t.Errorf("bob's unread untouched: %s", w.Body.String())
	}
}

func TestSendingAndTemplatesNeedAdminRoles(t *testing.T) {
	r := newServer(&fakeStore{})
	user := token(t, uuid.New(), func(c jwt.MapClaims) { c["role"] = "Employee" }, nil)
	if w := do(r, http.MethodPost, "/api/v1/notification/send", user, `{"recipientId":"`+uuid.NewString()+`","subject":"x"}`); w.Code != http.StatusForbidden {
		t.Errorf("employee send: got %d", w.Code)
	}
	if w := do(r, http.MethodPost, "/api/v1/notification/templates", user, `{"name":"a","subject":"b"}`); w.Code != http.StatusForbidden {
		t.Errorf("employee template create: got %d", w.Code)
	}
	super := token(t, uuid.New(), func(c jwt.MapClaims) { c["is_super_admin"] = "true" }, nil)
	for body, want := range map[string]int{
		`{"recipientId":"` + uuid.NewString() + `","subject":"ok"}`:                               http.StatusOK,
		`{"recipientId":"` + uuid.NewString() + `","subject":"  "}`:                               http.StatusBadRequest,
		`{"subject":"no recipient"}`:                                                              http.StatusBadRequest,
		`{"recipientId":"` + uuid.NewString() + `","subject":"x","type":"fax"}`:                   http.StatusBadRequest,
		`{"recipientId":"` + uuid.NewString() + `","subject":"` + strings.Repeat("a", 501) + `"}`: http.StatusBadRequest,
	} {
		if w := do(r, http.MethodPost, "/api/v1/notification/send", super, body); w.Code != want {
			t.Errorf("super admin send %.40s: got %d, want %d", body, w.Code, want)
		}
	}
}

func TestHubNeverSendsOnAClosedChannel(t *testing.T) {
	hub := sse.NewHub()
	rid := uuid.New()
	var wg sync.WaitGroup
	stop := make(chan struct{})
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
				hub.Broadcast(models.Notification{RecipientId: rid})
			}
		}
	}()
	for i := 0; i < 2000; i++ {
		ch := hub.Subscribe(rid.String())
		hub.Unsubscribe(rid.String(), ch)
	}
	close(stop)
	wg.Wait()

	// Beyond the cap the oldest stream is closed, and unsubscribing it later is harmless.
	var chans []chan models.Notification
	for i := 0; i < sse.MaxStreamsPerRecipient+1; i++ {
		chans = append(chans, hub.Subscribe(rid.String()))
	}
	if _, open := <-chans[0]; open {
		t.Fatal("oldest stream should be closed")
	}
	hub.Unsubscribe(rid.String(), chans[0])
	if n := hub.Count(rid.String()); n != sse.MaxStreamsPerRecipient {
		t.Fatalf("open streams: %d", n)
	}
}
