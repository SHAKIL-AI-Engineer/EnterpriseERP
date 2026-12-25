package models

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Notification types
const (
	TypeEmail = "Email"
	TypeSMS   = "SMS"
	TypeInApp = "InApp"
)

// Notification statuses
const (
	StatusPending = "Pending"
	StatusSent    = "Sent"
	StatusFailed  = "Failed"
	StatusRead    = "Read"
)

// Notification maps to the existing EF Core Notifications table (PascalCase columns).
type Notification struct {
	ID             uuid.UUID  `gorm:"column:Id;type:uniqueidentifier;primaryKey" json:"id"`
	RecipientId    uuid.UUID  `gorm:"column:RecipientId;type:uniqueidentifier;not null" json:"recipientId"`
	RecipientEmail string     `gorm:"column:RecipientEmail;size:255" json:"recipientEmail"`
	RecipientPhone string     `gorm:"column:RecipientPhone;size:50" json:"recipientPhone"`
	Type           string     `gorm:"column:Type;size:20;not null" json:"type"`
	Subject        string     `gorm:"column:Subject;size:500;not null" json:"subject"`
	Body           string     `gorm:"column:Body;type:nvarchar(max)" json:"body"`
	Status         string     `gorm:"column:Status;size:20;not null" json:"status"`
	SentAt         *time.Time `gorm:"column:SentAt" json:"sentAt"`
	ErrorMessage   *string    `gorm:"column:ErrorMessage;size:1000" json:"errorMessage"`
	CreatedAt      time.Time  `gorm:"column:CreatedAt" json:"createdAt"`
	CreatedBy      *uuid.UUID `gorm:"column:CreatedBy;type:uniqueidentifier" json:"createdBy"`
	UpdatedAt      *time.Time `gorm:"column:UpdatedAt" json:"updatedAt"`
	UpdatedBy      *uuid.UUID `gorm:"column:UpdatedBy;type:uniqueidentifier" json:"updatedBy"`
	IsDeleted      bool       `gorm:"column:IsDeleted" json:"isDeleted"`
	DeletedAt      *time.Time `gorm:"column:DeletedAt" json:"deletedAt"`
	DeletedBy      *uuid.UUID `gorm:"column:DeletedBy;type:uniqueidentifier" json:"deletedBy"`
}

func (Notification) TableName() string { return "Notifications" }

// SendNotificationRequest sends to RecipientId and/or every id in RecipientIds.
type SendNotificationRequest struct {
	RecipientId    uuid.UUID   `json:"recipientId"`
	RecipientIds   []uuid.UUID `json:"recipientIds"`
	RecipientEmail string      `json:"recipientEmail"`
	RecipientPhone string      `json:"recipientPhone"`
	Type           string      `json:"type"`
	Subject        string      `json:"subject"`
	Body           string      `json:"body"`
}

type NotificationTemplate struct {
	ID        uuid.UUID  `gorm:"column:Id;type:uniqueidentifier;primaryKey" json:"id"`
	Name      string     `gorm:"column:Name;size:255;not null" json:"name"`
	Type      string     `gorm:"column:Type;size:20;not null" json:"type"`
	Subject   string     `gorm:"column:Subject;size:500;not null" json:"subject"`
	Body      string     `gorm:"column:Body;type:nvarchar(max)" json:"body"`
	IsActive  bool       `gorm:"column:IsActive" json:"isActive"`
	IsDeleted bool       `gorm:"column:IsDeleted" json:"isDeleted"`
	CreatedAt time.Time  `gorm:"column:CreatedAt" json:"createdAt"`
	CreatedBy *uuid.UUID `gorm:"column:CreatedBy;type:uniqueidentifier" json:"createdBy"`
	UpdatedAt *time.Time `gorm:"column:UpdatedAt" json:"updatedAt"`
	UpdatedBy *uuid.UUID `gorm:"column:UpdatedBy;type:uniqueidentifier" json:"updatedBy"`
	DeletedAt *time.Time `gorm:"column:DeletedAt" json:"deletedAt"`
	DeletedBy *uuid.UUID `gorm:"column:DeletedBy;type:uniqueidentifier" json:"deletedBy"`
}

func (NotificationTemplate) TableName() string { return "NotificationTemplates" }

// CreateTemplateRequest is what a client may set on a new template.
type CreateTemplateRequest struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	Subject  string `json:"subject"`
	Body     string `json:"body"`
	IsActive *bool  `json:"isActive"`
}

// ToTemplate validates the request and builds the template, or returns an error message.
func (r CreateTemplateRequest) ToTemplate() (NotificationTemplate, string) {
	t := NotificationTemplate{
		Name:     strings.TrimSpace(r.Name),
		Subject:  strings.TrimSpace(r.Subject),
		Body:     strings.TrimSpace(r.Body),
		IsActive: r.IsActive == nil || *r.IsActive,
	}
	switch strings.ToLower(strings.TrimSpace(r.Type)) {
	case "", "inapp":
		t.Type = TypeInApp
	case "email":
		t.Type = TypeEmail
	case "sms":
		t.Type = TypeSMS
	default:
		return t, "type must be InApp, Email or SMS"
	}
	switch {
	case t.Name == "" || utf8.RuneCountInString(t.Name) > 255:
		return t, "name is required (max 255 characters)"
	case t.Subject == "" || utf8.RuneCountInString(t.Subject) > 500:
		return t, "subject is required (max 500 characters)"
	case utf8.RuneCountInString(t.Body) > 20000:
		return t, "body is too long"
	}
	return t, ""
}
