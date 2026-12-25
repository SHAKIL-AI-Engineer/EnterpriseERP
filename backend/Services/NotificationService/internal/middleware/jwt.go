package middleware

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// Context keys set by JWTAuth.
const (
	KeyUserID       = "userId"
	KeyUserName     = "userName"
	KeyRoles        = "roles"
	KeyIsSuperAdmin = "isSuperAdmin"
)

const roleClaimURI = "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"

// JWTAuth validates Bearer tokens issued by AuthService (HS256, same key, issuer and audience as the .NET host).
// Only full sign-in tokens are accepted: the short-lived "pending 2FA" token shares the key, issuer and audience,
// so it is refused explicitly.
func JWTAuth(signingKey, issuer, audience string) gin.HandlerFunc {
	parser := jwt.NewParser(
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(issuer),
		jwt.WithAudience(audience),
		jwt.WithExpirationRequired(),
		jwt.WithLeeway(30*time.Second), // as the .NET host allows
	)
	keyFunc := func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return []byte(signingKey), nil
	}

	return func(c *gin.Context) {
		tokenString := ""
		if authHeader := c.GetHeader("Authorization"); authHeader != "" {
			parts := strings.SplitN(authHeader, " ", 2)
			if len(parts) == 2 && strings.EqualFold(parts[0], "Bearer") {
				tokenString = strings.TrimSpace(parts[1])
			}
		}
		// EventSource cannot send headers, so the stream may pass the token in the query string.
		if tokenString == "" && strings.Contains(c.Request.URL.Path, "/stream") {
			tokenString = c.Query("access_token")
		}
		if tokenString == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "missing Authorization header"})
			return
		}

		claims := jwt.MapClaims{}
		token, err := parser.ParseWithClaims(tokenString, claims, keyFunc)
		if err != nil || !token.Valid {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid or expired token"})
			return
		}
		if amr, _ := claims["amr"].(string); strings.EqualFold(amr, "pending2fa") {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "two-factor sign-in is not complete"})
			return
		}
		sub, _ := claims["sub"].(string)
		userID, err := uuid.Parse(sub)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "token has no user"})
			return
		}

		c.Set(KeyUserID, userID)
		if name, ok := claims["unique_name"].(string); ok {
			c.Set(KeyUserName, name)
		}
		c.Set(KeyRoles, rolesOf(claims))
		superAdmin, _ := claims["is_super_admin"].(string)
		c.Set(KeyIsSuperAdmin, strings.EqualFold(superAdmin, "true"))
		c.Next()
	}
}

// rolesOf reads roles from either role claim name, as a single string or a list.
func rolesOf(claims jwt.MapClaims) []string {
	seen := map[string]struct{}{}
	var out []string
	add := func(v any) {
		switch r := v.(type) {
		case string:
			if _, ok := seen[r]; !ok && r != "" {
				seen[r] = struct{}{}
				out = append(out, r)
			}
		case []any:
			for _, x := range r {
				if s, ok := x.(string); ok {
					if _, dup := seen[s]; !dup && s != "" {
						seen[s] = struct{}{}
						out = append(out, s)
					}
				}
			}
		}
	}
	add(claims[roleClaimURI])
	add(claims["role"])
	return out
}

// UserID returns the signed-in user's id (set by JWTAuth).
func UserID(c *gin.Context) uuid.UUID {
	if v, ok := c.Get(KeyUserID); ok {
		if id, ok := v.(uuid.UUID); ok {
			return id
		}
	}
	return uuid.Nil
}

// HasAnyRole reports whether the user is a super admin or holds one of the roles (case-insensitive).
func HasAnyRole(c *gin.Context, roles ...string) bool {
	if v, ok := c.Get(KeyIsSuperAdmin); ok {
		if b, _ := v.(bool); b {
			return true
		}
	}
	v, _ := c.Get(KeyRoles)
	held, _ := v.([]string)
	for _, h := range held {
		for _, r := range roles {
			if strings.EqualFold(h, r) {
				return true
			}
		}
	}
	return false
}

// RequireRole aborts with 403 unless the user holds one of the roles.
func RequireRole(roles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !HasAnyRole(c, roles...) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "you don't have permission to do this"})
			return
		}
		c.Next()
	}
}
