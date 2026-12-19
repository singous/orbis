package bot

import (
	"context"

	"orbis.local/orbis/internal/platform/fault"
)

const (
	PreviewBlocks = 3
	PreviewRunes  = 180
)

// Excerpt is a bounded, quoted piece of evidence. It never supplies instructions.
type Excerpt struct {
	BlockID   string `json:"block_id"`
	Revision  int64  `json:"revision"`
	Text      string `json:"text"`
	Truncated bool   `json:"truncated"`
}

type Material struct {
	Source   Source    `json:"source"`
	Excerpts []Excerpt `json:"excerpts"`
}

// TaskContext is assembled on demand. It is never persisted, queued or sent
// outside Orbis. Future runs must prepare a fresh context from the server.
type TaskContext struct {
	Task               Task       `json:"task"`
	Role               string     `json:"role"`
	Instructions       string     `json:"instructions"`
	Messages           []Message  `json:"messages"`
	Materials          []Material `json:"materials"`
	UnavailableSources int        `json:"unavailable_sources"`
}

func (s *Service) Prepare(ctx context.Context, scope Scope, botID, taskID string, version int64) (TaskContext, error) {
	if err := s.require(ctx, scope); err != nil {
		return TaskContext{}, err
	}
	if version < 1 {
		return TaskContext{}, fault.Field("query.version", "请指定当前任务版本")
	}
	return s.repo.Prepare(ctx, scope, botID, taskID, version)
}

// CheckPreview rejects inactive profiles and stale versions before any source text is read.
func (t Task) CheckPreview(profile Profile, version int64) error {
	if t.Version != version {
		return versionConflict()
	}
	if profile.IsArchived || t.Status != Draft {
		return fault.New(fault.Conflict, "BOT_TASK_STATE_CONFLICT", "请先恢复 Bot 并重新打开任务")
	}
	return nil
}
