package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"notificationservice/internal/config"
	"notificationservice/internal/db"
	"notificationservice/internal/handlers"
	"notificationservice/internal/middleware"
	"notificationservice/internal/repository"
	"notificationservice/internal/sse"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config error: %v", err)
	}
	if err := cfg.CheckSigningKey(gin.Mode() == gin.ReleaseMode); err != nil {
		log.Fatalf("config error: %v", err)
	}

	database, err := db.Open(cfg.ConnectionString)
	if err != nil {
		log.Fatalf("database connection error: %v", err)
	}

	if cfg.Database.AutoMigrate {
		if err := db.Migrate(database); err != nil {
			log.Fatalf("database migration error: %v", err)
		}
		log.Println("Database migration completed")
	}

	hub := sse.Default

	notifRepo := repository.New(database)
	tmplRepo := repository.NewTemplates(database)

	notifHandler := handlers.NewNotificationHandler(notifRepo, hub)
	tmplHandler := handlers.NewTemplateHandler(tmplRepo)
	streamHandler := handlers.NewStreamHandler(hub)

	r := gin.Default()

	// CORS: browsers normally reach this service same-origin through Platform.Host, so only the
	// configured origins (NOTIFICATION_ALLOWED_ORIGINS, comma-separated) get CORS headers.
	allowed := cfg.AllowedOriginSet()
	r.Use(func(c *gin.Context) {
		if origin := c.GetHeader("Origin"); origin != "" {
			if _, ok := allowed[strings.TrimRight(origin, "/")]; ok {
				c.Header("Access-Control-Allow-Origin", origin)
				c.Header("Vary", "Origin")
				c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
				c.Header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Company-Id, X-Tenant-Id")
				c.Header("Access-Control-Allow-Credentials", "true")
			}
		}
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	})

	// Health endpoint (public)
	r.GET("/health", func(c *gin.Context) {
		sqlDB, err := database.DB()
		if err != nil || sqlDB.Ping() != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unhealthy"})
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"status":  "healthy",
			"service": "NotificationService",
			"port":    cfg.Port,
		})
	})

	auth := middleware.JWTAuth(cfg.Jwt.SigningKey, cfg.Jwt.Issuer, cfg.Jwt.Audience)

	v1 := r.Group("/api/v1/notification", auth)
	registerRoutes(v1, notifHandler, streamHandler, tmplHandler)

	host := strings.TrimSpace(os.Getenv("NOTIFICATION_HOST"))
	if host == "" {
		// Loopback only: the Platform.Host YARP route is the single internal
		// entry point, and the edge proxy is the only public listener.
		host = "127.0.0.1"
	}
	addr := fmt.Sprintf("%s:%s", host, cfg.Port)
	log.Printf("NotificationService (Go/Gin) listening on http://%s", addr)
	if err := r.Run(addr); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

// registerRoutes wires the API. Every route needs a valid sign-in; the signed-in user only ever sees,
// reads or deletes their own notifications. Sending and creating templates need an admin role.
func registerRoutes(v1 *gin.RouterGroup, n *handlers.NotificationHandler, s *handlers.StreamHandler, t *handlers.TemplateHandler) {
	// The signed-in user's own notifications.
	v1.GET("/me", n.ListMine)
	v1.GET("/me/unread-count", n.UnreadCountMine)
	v1.PUT("/me/read-all", n.MarkAllRead)
	v1.GET("/me/stream", s.StreamMine)
	v1.PUT("/:id/read", n.MarkRead)
	v1.DELETE("/:id", n.Delete)

	// Older paths, kept for existing clients; the id must be the signed-in user's.
	v1.GET("/recipient/:recipientId", n.ListByRecipient)
	v1.GET("/unread-count/:recipientId", n.UnreadCount)
	v1.GET("/stream/:recipientId", s.Stream)

	v1.POST("/send", middleware.RequireRole(handlers.SenderRoles...), n.Send)

	v1.GET("/templates", t.List)
	v1.GET("/templates/:id", t.GetByID)
	v1.POST("/templates", middleware.RequireRole(handlers.TemplateAdminRoles...), t.Create)
}
