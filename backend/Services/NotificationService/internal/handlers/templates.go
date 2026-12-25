package handlers

import (
	"errors"
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"notificationservice/internal/middleware"
	"notificationservice/internal/models"
	"notificationservice/internal/repository"
)

// TemplateAdminRoles may create templates.
var TemplateAdminRoles = []string{"SuperAdmin", "CompanyAdmin", "Admin"}

type TemplateHandler struct {
	repo *repository.TemplateRepository
}

func NewTemplateHandler(repo *repository.TemplateRepository) *TemplateHandler {
	return &TemplateHandler{repo: repo}
}

// GET /api/v1/notification/templates
func (h *TemplateHandler) List(c *gin.Context) {
	list, err := h.repo.List()
	if err != nil {
		log.Printf("list templates: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch templates"})
		return
	}
	c.JSON(http.StatusOK, list)
}

// GET /api/v1/notification/templates/:id
func (h *TemplateHandler) GetByID(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}
	t, err := h.repo.GetByID(id)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "template not found"})
			return
		}
		log.Printf("get template: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch template"})
		return
	}
	c.JSON(http.StatusOK, t)
}

// POST /api/v1/notification/templates  (admins only; id, audit and delete fields come from the server)
func (h *TemplateHandler) Create(c *gin.Context) {
	var req models.CreateTemplateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	t, msg := req.ToTemplate()
	if msg != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}
	by := middleware.UserID(c)
	t.CreatedBy = &by
	if err := h.repo.Create(&t); err != nil {
		log.Printf("create template: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create template"})
		return
	}
	c.JSON(http.StatusCreated, t)
}
