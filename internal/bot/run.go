package bot

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/platform/security"
)

const (
	Queued    = "queued"
	Running   = "running"
	Succeeded = "succeeded"
	Failed    = "failed"

	MaxReply          = 16000
	RunHistory        = 10
	QueueLifetime     = 15 * time.Minute
	RunTimeout        = 2 * time.Minute
	stopCheckInterval = time.Second
)

var (
	ErrModelChanged    = errors.New("workspace model selection changed")
	ErrInvalidContext  = errors.New("task context no longer available")
	ErrInvalidReply    = errors.New("provider did not return a complete text reply")
	ErrIncompleteReply = errors.New("provider stopped before completing the reply")
)

// Target identifies the resolved workspace deployment. Revision must change
// when routing, credentials or effective configuration change.
type Target struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Revision  string `json:"revision"`
	MaxOutput int    `json:"-"`
}

type Run struct {
	ID           string `json:"id"`
	TaskVersion  int64  `json:"task_version"`
	ModelName    string `json:"model_name"`
	Status       string `json:"status"`
	Reply        string `json:"reply"`
	Failure      string `json:"failure"`
	Hidden       bool   `json:"hidden"`
	QueuedAtMS   int64  `json:"queued_at_ms" gorm:"column:queued_at_ms"`
	FinishedAtMS *int64 `json:"finished_at_ms" gorm:"column:finished_at_ms"`
}

type Job struct {
	Scope
	ID, BotID, TaskID      string
	Version                int64
	ModelID, ModelRevision string
	SourceFingerprint      string
}

// Generator is the Bot-facing port. The model layer owns credentials,
// authorization, transport and metering. A nil target means no usable model.
// Implementations must check the pinned target and respect cancellation.
type Generator interface {
	Target(context.Context, Scope) (*Target, error)
	Reply(context.Context, Job, TaskContext) (string, error)
}

type Queue interface {
	Claim(context.Context, int64) (*Job, error)
	Active(context.Context, Job, int64) (bool, error)
	Finish(context.Context, Job, int64, string, string) error
}

// Fingerprint binds the entire ordered set of source identities and revisions.
// Fail closed if a previously readable source disappears or changes.
func Fingerprint(sources []Source, unavailable int) (string, error) {
	if unavailable > 0 {
		return "", sourceConflict()
	}
	for _, src := range sources {
		if src.Changed {
			return "", sourceConflict()
		}
	}
	buf, err := json.Marshal(sources)
	if err != nil {
		return "", err
	}
	return security.Digest(string(buf)), nil
}

func sourceConflict() error {
	return fault.New(fault.Conflict, "BOT_SOURCE_CHANGED", "参考资料已变化，请核对后重新保存文档选择")
}

func (in Write) CheckTarget() error {
	if in.Target == nil {
		return fault.New(fault.Unavailable, "BOT_MODEL_UNAVAILABLE", "当前工作空间未接入可用模型")
	}
	if in.Target.ID != in.ModelID || in.Target.Revision != in.ModelRevision {
		return fault.New(fault.Conflict, "BOT_MODEL_CHANGED", "模型配置已变化，请重新查看任务简报")
	}
	return nil
}

// ProcessNext consumes one explicitly queued request. No process, retry loop or
// model request is started for a saved draft or an unconfigured workspace.
func (s *Service) ProcessNext(ctx context.Context) (bool, error) {
	if s.generator == nil {
		return false, nil
	}
	job, err := s.repo.Claim(ctx, s.clock.Now().UnixMilli())
	if err != nil || job == nil {
		return false, err
	}
	reply, reason, runErr := s.run(ctx, *job)
	// A shutdown can interrupt an upstream request whose cost is already
	// incurred. Close its local record with a separate, bounded cleanup window.
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if err := s.repo.Finish(cleanup, *job, s.clock.Now().UnixMilli(), reply, reason); err != nil {
		return true, fmt.Errorf("finish bot run %s: %w", job.ID, errors.Join(err, runErr))
	}
	if runErr != nil {
		return true, fmt.Errorf("bot run %s (%s): %w", job.ID, reason, runErr)
	}
	return true, nil
}

func (s *Service) run(parent context.Context, job Job) (string, string, error) {
	ctx, cancel := context.WithTimeout(parent, RunTimeout)
	defer cancel()
	material, err := s.repo.Prepare(ctx, job.Scope, job.BotID, job.TaskID, job.Version)
	if err != nil {
		return "", "context_unavailable", err
	}
	sources := make([]Source, 0, len(material.Materials))
	for _, m := range material.Materials {
		sources = append(sources, m.Source)
	}
	stamp, err := Fingerprint(sources, material.UnavailableSources)
	if err != nil || stamp != job.SourceFingerprint {
		return "", "source_changed", err
	}
	current, err := s.generator.Target(ctx, job.Scope)
	if err != nil {
		return "", "model_unavailable", err
	}
	if current == nil || job.ModelID != current.ID || job.ModelRevision != current.Revision {
		return "", "model_changed", nil
	}
	ok, err := s.repo.Active(ctx, job, s.clock.Now().UnixMilli())
	if err != nil || !ok {
		return "", "interrupted", err
	}

	// Observe cancellation across API and worker processes. Join the watcher
	// before finishing so it cannot keep accessing a released repository.
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(stopCheckInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				active, err := s.repo.Active(ctx, job, s.clock.Now().UnixMilli())
				if err != nil || !active {
					cancel()
					return
				}
			}
		}
	}()
	material.Target = current
	text, err := s.generator.Reply(ctx, job, material)
	cause := ctx.Err()
	cancel()
	<-done
	if cause != nil {
		return "", "interrupted", errors.Join(cause, err)
	}
	switch {
	case errors.Is(err, ErrModelChanged):
		return "", "model_changed", err
	case errors.Is(err, ErrInvalidContext):
		return "", "context_unavailable", err
	case errors.Is(err, ErrIncompleteReply):
		return "", "incomplete_reply", err
	case errors.Is(err, ErrInvalidReply):
		return "", "invalid_result", err
	case err != nil:
		return "", "generation_failed", err
	}
	text = strings.TrimSpace(text)
	if text == "" || !validText(text, MaxReply) {
		return "", "invalid_result", nil
	}
	return text, "", nil
}
