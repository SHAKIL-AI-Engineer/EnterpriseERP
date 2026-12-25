package repository

import (
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"notificationservice/internal/models"
)

// ErrNotFound means no row matched (or it belongs to someone else).
var ErrNotFound = errors.New("not found")

const (
	DefaultPageSize = 30
	MaxPageSize     = 200
)

// ListQuery pages through one recipient's notifications, newest first.
type ListQuery struct {
	RecipientID uuid.UUID
	UnreadOnly  bool
	// Before returns notifications created strictly before this time (the last item's createdAt).
	Before *time.Time
	Limit  int
}

// Store is what the handlers need; NotificationRepository implements it over SQL Server.
type Store interface {
	Create(n *models.Notification) error
	List(q ListQuery) ([]models.Notification, error)
	UnreadCount(recipientID uuid.UUID) (int64, error)
	MarkRead(recipientID, id uuid.UUID) error
	MarkAllRead(recipientID uuid.UUID) (int64, error)
	Delete(recipientID, id uuid.UUID, by uuid.UUID) error
}

type NotificationRepository struct {
	db *gorm.DB
}

func New(db *gorm.DB) *NotificationRepository {
	return &NotificationRepository{db: db}
}

func (r *NotificationRepository) Create(n *models.Notification) error {
	if n.ID == uuid.Nil {
		n.ID = uuid.New()
	}
	if n.Type == "" {
		n.Type = models.TypeInApp
	}
	now := time.Now()
	n.Status = models.StatusSent
	n.SentAt = &now
	n.CreatedAt = now
	return r.db.Create(n).Error
}

func ClampLimit(limit int) int {
	if limit <= 0 {
		return DefaultPageSize
	}
	if limit > MaxPageSize {
		return MaxPageSize
	}
	return limit
}

func (r *NotificationRepository) List(q ListQuery) ([]models.Notification, error) {
	tx := r.db.Where("RecipientId = ? AND IsDeleted = 0", q.RecipientID)
	if q.UnreadOnly {
		tx = tx.Where("Status <> ?", models.StatusRead)
	}
	if q.Before != nil {
		tx = tx.Where("CreatedAt < ?", *q.Before)
	}
	list := make([]models.Notification, 0)
	err := tx.Order("CreatedAt DESC").Limit(ClampLimit(q.Limit)).Find(&list).Error
	return list, err
}

func (r *NotificationRepository) UnreadCount(recipientID uuid.UUID) (int64, error) {
	var count int64
	err := r.db.Model(&models.Notification{}).
		Where("RecipientId = ? AND Status <> ? AND IsDeleted = 0", recipientID, models.StatusRead).
		Count(&count).Error
	return count, err
}

// MarkRead marks one of the recipient's own notifications read. Marking an already-read one is not an error.
func (r *NotificationRepository) MarkRead(recipientID, id uuid.UUID) error {
	var n models.Notification
	if err := r.db.Select("Id", "Status").Where("Id = ? AND RecipientId = ? AND IsDeleted = 0", id, recipientID).First(&n).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrNotFound
		}
		return err
	}
	if n.Status == models.StatusRead {
		return nil
	}
	return r.db.Model(&models.Notification{}).
		Where("Id = ? AND RecipientId = ?", id, recipientID).
		Updates(map[string]any{"Status": models.StatusRead, "UpdatedAt": time.Now(), "UpdatedBy": recipientID}).Error
}

func (r *NotificationRepository) MarkAllRead(recipientID uuid.UUID) (int64, error) {
	res := r.db.Model(&models.Notification{}).
		Where("RecipientId = ? AND Status <> ? AND IsDeleted = 0", recipientID, models.StatusRead).
		Updates(map[string]any{"Status": models.StatusRead, "UpdatedAt": time.Now(), "UpdatedBy": recipientID})
	return res.RowsAffected, res.Error
}

func (r *NotificationRepository) Delete(recipientID, id uuid.UUID, by uuid.UUID) error {
	res := r.db.Model(&models.Notification{}).
		Where("Id = ? AND RecipientId = ? AND IsDeleted = 0", id, recipientID).
		Updates(map[string]any{"IsDeleted": true, "DeletedAt": time.Now(), "DeletedBy": by})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

type TemplateRepository struct {
	db *gorm.DB
}

func NewTemplates(db *gorm.DB) *TemplateRepository {
	return &TemplateRepository{db: db}
}

func (r *TemplateRepository) List() ([]models.NotificationTemplate, error) {
	list := make([]models.NotificationTemplate, 0)
	err := r.db.Where("IsDeleted = 0").Order("CreatedAt DESC").Find(&list).Error
	return list, err
}

func (r *TemplateRepository) GetByID(id uuid.UUID) (*models.NotificationTemplate, error) {
	var t models.NotificationTemplate
	err := r.db.Where("Id = ? AND IsDeleted = 0", id).First(&t).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &t, nil
}

func (r *TemplateRepository) Create(t *models.NotificationTemplate) error {
	t.ID = uuid.New()
	t.CreatedAt = time.Now()
	return r.db.Create(t).Error
}
