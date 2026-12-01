// Package collaborator owns account-bound document invitations and access.
package collaborator

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/platform/security"
)

type Scope struct{ ActorID, WorkspaceID, DocumentID string }
type User struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}
type Member struct {
	User
	Role        string `json:"role"`
	CreatedAtMS int64  `json:"created_at_ms"`
}
type Request struct {
	User
	Role        string `json:"role"`
	Version     int64  `json:"version"`
	CreatedAtMS int64  `json:"created_at_ms"`
}
type Link struct {
	DocumentID string `json:"document_id"`
	Generation string `json:"-"`
	Role       string `json:"role"`
	Approval   bool   `json:"require_approval"`
	Version    int64  `json:"version"`
	Path       string `json:"path"`
}
type Permissions struct {
	CanEdit bool `json:"can_edit"`
	View    bool `json:"view"`
	Manage  bool `json:"manage"`
}

type Management struct {
	CanManage bool      `json:"can_manage"`
	Members   []Member  `json:"members"`
	Requests  []Request `json:"requests"`
	Link      *Link     `json:"link"`
}
type Access struct {
	DocumentID  string `json:"document_id"`
	WorkspaceID string `json:"workspace_id"`
	Title       string `json:"title"`
	Role        string `json:"role"`
}
type Joined struct {
	Access
	Status string `json:"status"`
}
type LinkChange struct {
	Role            string `json:"role"`
	Approval        bool   `json:"require_approval"`
	ExpectedVersion int64  `json:"expected_version"`
	Reset           bool   `json:"reset"`
}
type Repository interface {
	Permissions(context.Context, Scope) (Permissions, error)
	Asset(context.Context, Scope, string, int64) error
	Manage(context.Context, Scope) (Management, error)
	Users(context.Context, Scope, string) ([]User, error)
	Add(context.Context, Scope, string, string) error
	Remove(context.Context, Scope, string) error
	SaveLink(context.Context, Scope, LinkChange) (Link, error)
	Join(context.Context, string, string, string) (Joined, error)
	Decide(context.Context, Scope, string, int64, bool) error
	Access(context.Context, string, string) (Access, error)
	Shared(context.Context, string) ([]Access, error)
}
type Service struct {
	repo   Repository
	signer *security.CursorSigner
}

func New(repo Repository, key string) *Service {
	return &Service{repo: repo, signer: security.NewCursorSigner("document-invitation:" + key)}
}

type linkToken struct {
	DocumentID string `json:"d"`
	Generation string `json:"g"`
}

func (s *Service) withPath(link *Link) error {
	token, err := s.signer.Encode(linkToken{link.DocumentID, link.Generation})
	link.Path = "/document-invitations/" + token
	return err
}
func (s *Service) Permissions(ctx context.Context, scope Scope) (Permissions, error) {
	return s.repo.Permissions(ctx, scope)
}

func (s *Service) Manage(ctx context.Context, scope Scope) (Management, error) {
	result, err := s.repo.Manage(ctx, scope)
	if err == nil && result.Link != nil {
		err = s.withPath(result.Link)
	}
	return result, err
}
func (s *Service) Users(ctx context.Context, scope Scope, query string) ([]User, error) {
	query = strings.TrimSpace(query)
	if len(query) < 1 || len(query) > 240 {
		return nil, fault.Field("query.q", "请输入用户名或邮箱")
	}
	return s.repo.Users(ctx, scope, query)
}
func validRole(role string) bool { return role == "viewer" || role == "editor" }
func validUser(user string) bool {
	id, err := uuid.Parse(user)
	return err == nil && id != uuid.Nil && id.String() == user
}
func (s *Service) Add(ctx context.Context, scope Scope, user, role string) error {
	if !validUser(user) || !validRole(role) {
		return fault.Field("body", "用户或权限无效")
	}
	return s.repo.Add(ctx, scope, user, role)
}
func (s *Service) Remove(ctx context.Context, scope Scope, user string) error {
	if !validUser(user) {
		return fault.Field("user_id", "用户无效")
	}
	return s.repo.Remove(ctx, scope, user)
}
func (s *Service) SaveLink(ctx context.Context, scope Scope, input LinkChange) (Link, error) {
	if !validRole(input.Role) || input.ExpectedVersion < 0 {
		return Link{}, fault.Field("body", "链接权限或版本无效")
	}
	link, err := s.repo.SaveLink(ctx, scope, input)
	if err == nil {
		err = s.withPath(&link)
	}
	return link, err
}
func (s *Service) Join(ctx context.Context, user, token string) (Joined, error) {
	var value linkToken
	if s.signer.Decode(token, &value) != nil || !validUser(value.DocumentID) || !validUser(value.Generation) {
		return Joined{}, fault.Missing()
	}
	return s.repo.Join(ctx, user, value.DocumentID, value.Generation)
}
func (s *Service) Decide(ctx context.Context, scope Scope, user string, version int64, approve bool) error {
	if !validUser(user) || version < 1 {
		return fault.Field("body", "审批参数无效")
	}
	return s.repo.Decide(ctx, scope, user, version, approve)
}
func (s *Service) Access(ctx context.Context, user, document string) (Access, error) {
	if !validUser(document) {
		return Access{}, fault.Missing()
	}
	return s.repo.Access(ctx, user, document)
}
func (s *Service) Shared(ctx context.Context, user string) ([]Access, error) {
	return s.repo.Shared(ctx, user)
}

func (s *Service) Asset(ctx context.Context, scope Scope, id string, version int64) error {
	return s.repo.Asset(ctx, scope, id, version)
}
