package document

import (
	"context"
	"regexp"
	"time"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

var presenceCursorPattern = regexp.MustCompile(`^[it]:[0-9]{1,10}:[0-9]{1,16}:(0|-1)$`)

const PresenceLifetime = 45 * time.Second

// PresencePosition 只描述共享正文中的位置，不携带私有草稿。
type PresencePosition struct {
	Cursor  string  `json:"cursor,omitempty"`
	BlockID *string `json:"block_id"`
	Editing bool    `json:"editing"`
}

type Presence struct {
	SessionID string `json:"session_id"`
	UserID    string `json:"user_id"`
	UserName  string `json:"user_name"`
	PresencePosition
}

type PresenceRepository interface {
	TouchPresence(context.Context, DirectoryScope, string, PresencePosition, int64) error
	ListPresence(context.Context, DirectoryScope, int64) ([]Presence, error)
	RemovePresence(context.Context, DirectoryScope, string) error
}

func (s *Service) TouchPresence(ctx context.Context, scope DirectoryScope, session string, position PresencePosition) error {
	permission := workspace.Read
	if position.Editing {
		permission = workspace.Edit
	}
	if err := s.access.Require(ctx, scope.ActorID, scope.WorkspaceID, permission); err != nil {
		return err
	}
	if position.Cursor != "" && (position.BlockID == nil || !presenceCursorPattern.MatchString(position.Cursor)) {
		return fault.Field("presence.cursor", "光标位置无效")
	}
	if position.BlockID != nil {
		id, err := uuid.Parse(*position.BlockID)
		if err != nil || id == uuid.Nil || id.String() != *position.BlockID {
			return fault.Field("presence.block_id", "编辑位置无效")
		}
	}
	repo, ok := s.repo.(PresenceRepository)
	if !ok {
		return CollaborationUnavailable()
	}
	return repo.TouchPresence(ctx, scope, session, position, s.clock.Now().UnixMilli())
}

func (s *Service) ListPresence(ctx context.Context, scope DirectoryScope) ([]Presence, error) {
	if err := s.access.Require(ctx, scope.ActorID, scope.WorkspaceID, workspace.Read); err != nil {
		return nil, err
	}
	repo, ok := s.repo.(PresenceRepository)
	if !ok {
		return nil, CollaborationUnavailable()
	}
	return repo.ListPresence(ctx, scope, s.clock.Now().UnixMilli())
}

func (s *Service) RemovePresence(ctx context.Context, scope DirectoryScope, session string) error {
	repo, ok := s.repo.(PresenceRepository)
	if !ok {
		return nil
	}
	return repo.RemovePresence(ctx, scope, session)
}
