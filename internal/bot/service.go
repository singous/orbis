// Package bot manages private assistants and explicit task drafts. Saving is never execution.
package bot

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"orbis.local/orbis/internal/platform/clock"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/platform/pagination"
	"orbis.local/orbis/internal/platform/security"
	"orbis.local/orbis/internal/workspace"
)

const (
	MaxSources  = 5
	MaxMessages = 40
	MaxText     = 4000
	MaxTitle    = 80
	Draft       = "draft"
	Cancelled   = "cancelled"
)

type Scope struct{ WorkspaceID, ActorID string }

type Profile struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Avatar       string `json:"avatar"`
	Role         string `json:"role"`
	Instructions string `json:"instructions"`
	IsPrimary    bool   `json:"is_primary"`
	IsArchived   bool   `json:"is_archived"`
	Version      int64  `json:"version"`
	CreatedAtMS  int64  `json:"created_at_ms" gorm:"column:created_at_ms"`
	UpdatedAtMS  int64  `json:"updated_at_ms" gorm:"column:updated_at_ms"`
}

type Task struct {
	ID          string `json:"id"`
	BotID       string `json:"bot_id"`
	Title       string `json:"title"`
	Status      string `json:"status"`
	Version     int64  `json:"version"`
	CreatedAtMS int64  `json:"created_at_ms" gorm:"column:created_at_ms"`
	UpdatedAtMS int64  `json:"updated_at_ms" gorm:"column:updated_at_ms"`
	// The task list reports only the current revision's execution state.
	RunStatus string `json:"run_status,omitempty" gorm:"->"`
}

type Message struct {
	Position    int    `json:"position"`
	Body        string `json:"body"`
	CreatedAtMS int64  `json:"created_at_ms" gorm:"column:created_at_ms"`
}

type Source struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Version int64  `json:"version"`
	Changed bool   `json:"changed"`
}

// Brief is the user's handoff, not a model request. A future run must resolve
// permissions, document versions and model availability again at execution time.
type Brief struct {
	Runs               []Run     `json:"runs"`
	Role               string    `json:"role"`
	Task               Task      `json:"task"`
	Instructions       string    `json:"instructions"`
	Messages           []Message `json:"messages"`
	Sources            []Source  `json:"sources"`
	UnavailableSources int       `json:"unavailable_sources"`
}

type Receipt struct {
	BotID   string  `json:"bot_id"`
	TaskID  *string `json:"task_id"`
	Version int64   `json:"version"`
}

type Action string

const (
	Create        Action = "create"
	Edit          Action = "edit"
	MakePrimary   Action = "make_primary"
	Archive       Action = "archive"
	Restore       Action = "restore"
	StartDraft    Action = "start_draft"
	EditMessage   Action = "edit_message"
	QueueReply    Action = "generate"
	AddMessage    Action = "add_message"
	ChangeSources Action = "change_sources"
	Cancel        Action = "cancel"
	Reopen        Action = "reopen"
)

type Change struct {
	ModelID, ModelRevision           string
	Position                         int
	BotVersion                       int64
	BotID, TaskID                    string
	OperationID                      string
	ExpectedVersion                  int64
	Action                           Action
	Name, Avatar, Role, Instructions string
	Body                             string
	DocumentIDs                      []string
}

type Write struct {
	Target *Target
	Scope
	Change
	Timestamp int64
	Hash      string
}

type Repository interface {
	Queue
	Profiles(context.Context, Scope, bool, pagination.Page) ([]Profile, int64, error)
	Profile(context.Context, Scope, string) (Profile, error)
	Tasks(context.Context, Scope, string, pagination.Page) ([]Task, int64, error)
	Brief(context.Context, Scope, string, string) (Brief, error)
	Prepare(context.Context, Scope, string, string, int64) (TaskContext, error)
	Receipt(context.Context, Scope, string) (Receipt, error)
	Apply(context.Context, Write) (Receipt, error)
}

type Access interface {
	Require(context.Context, string, string, workspace.Permission) error
}

type Service struct {
	generator Generator
	repo      Repository
	access    Access
	clock     clock.Clock
}

func New(repo Repository, access Access, c clock.Clock, generator Generator) *Service {
	return &Service{repo: repo, access: access, clock: c, generator: generator}
}

// Private drafts do not write to any shared resource. Document-only guest
// invitations do not establish a workspace membership on these routes.
func (s *Service) require(ctx context.Context, scope Scope) error {
	return s.access.Require(workspace.WithDocumentAccess(ctx, "", ""), scope.ActorID, scope.WorkspaceID, workspace.Read)
}

func (s *Service) Profiles(ctx context.Context, scope Scope, archived bool, page pagination.Page) ([]Profile, int64, error) {
	if err := s.require(ctx, scope); err != nil {
		return nil, 0, err
	}
	return s.repo.Profiles(ctx, scope, archived, page)
}
func (s *Service) Profile(ctx context.Context, scope Scope, id string) (Profile, error) {
	if err := s.require(ctx, scope); err != nil {
		return Profile{}, err
	}
	return s.repo.Profile(ctx, scope, id)
}
func (s *Service) Tasks(ctx context.Context, scope Scope, id string, page pagination.Page) ([]Task, int64, error) {
	if err := s.require(ctx, scope); err != nil {
		return nil, 0, err
	}
	return s.repo.Tasks(ctx, scope, id, page)
}
func (s *Service) Brief(ctx context.Context, scope Scope, id, taskID string) (Brief, error) {
	if err := s.require(ctx, scope); err != nil {
		return Brief{}, err
	}
	return s.repo.Brief(ctx, scope, id, taskID)
}

// Receipt checks a past write without resubmitting user content or starting work.
func (s *Service) Receipt(ctx context.Context, scope Scope, operationID string) (Receipt, error) {
	if err := s.require(ctx, scope); err != nil {
		return Receipt{}, err
	}
	return s.repo.Receipt(ctx, scope, operationID)
}

func (s *Service) Apply(ctx context.Context, scope Scope, input Change) (Receipt, error) {
	if err := s.require(ctx, scope); err != nil {
		return Receipt{}, err
	}
	if err := input.validate(); err != nil {
		return Receipt{}, err
	}
	raw, err := json.Marshal(input)
	if err != nil {
		return Receipt{}, err
	}
	w := Write{Scope: scope, Change: input, Timestamp: s.clock.Now().UnixMilli(), Hash: security.Digest(string(raw))}
	if input.Action == QueueReply && s.generator != nil {
		w.Target, err = s.generator.Target(ctx, scope)
		if err != nil {
			return Receipt{}, err
		}
	}
	return s.repo.Apply(ctx, w)
}

func validID(id string) bool {
	v, err := uuid.Parse(id)
	return err == nil && v != uuid.Nil && v.String() == id
}

func validText(s string, max int) bool {
	return !strings.ContainsRune(s, 0) && utf8.RuneCountInString(s) <= max
}

func (in *Change) validate() error {
	if in.Action == StartDraft && (in.BotVersion <= 0 || in.BotVersion > 9007199254740991) {
		return fault.Field("body.bot_version", "请提供有效的 Bot 版本")
	}
	if !validID(in.OperationID) {
		return fault.Field("body.operation_id", "需要标准 UUID 操作标识")
	}
	creating := in.Action == Create || in.Action == StartDraft
	if (creating && in.ExpectedVersion != 0) || (!creating && (in.ExpectedVersion < 1 || in.ExpectedVersion > 9007199254740991)) {
		return fault.Field("body.expected_version", "版本无效")
	}
	if in.Action != Create && !validID(in.BotID) {
		return fault.Field("path.bot_id", "需要有效的 Bot ID")
	}
	switch in.Action {
	case Create, Edit:
		in.Name = strings.TrimSpace(in.Name)
		in.Role = strings.TrimSpace(in.Role)
		in.Instructions = strings.TrimSpace(in.Instructions)
		if in.Name == "" || !validText(in.Name, 40) || strings.ContainsAny(in.Name, "\r\n") {
			return fault.Field("body.name", "名称需要 1 至 40 个字符")
		}
		if !validText(in.Role, 60) || strings.ContainsAny(in.Role, "\r\n") {
			return fault.Field("body.role", "职责最多 60 个字符")
		}
		if !validText(in.Instructions, MaxText) {
			return fault.Field("body.instructions", "长期要求最多 4000 个字符")
		}
		switch in.Avatar {
		case "tide", "sprout", "sun", "berry", "iris", "ink":
		default:
			return fault.Field("body.avatar", "请选择可用的头像")
		}
	case StartDraft, AddMessage, EditMessage, ChangeSources:
		if in.Action == EditMessage && (in.Position < 1 || in.Position > MaxMessages) {
			return fault.Field("path.position", "任务消息位置无效")
		}
		in.Body = strings.TrimSpace(in.Body)
		if in.Action != ChangeSources && (in.Body == "" || !validText(in.Body, MaxText)) {
			return fault.Field("body.body", "任务内容需要 1 至 4000 个字符")
		}
		if len(in.DocumentIDs) > MaxSources {
			return fault.Field("body.document_ids", "一次任务最多关联 5 篇文档")
		}
		seen := make(map[string]bool)
		for _, id := range in.DocumentIDs {
			if !validID(id) || seen[id] {
				return fault.Field("body.document_ids", "文档标识不正确或存在重复")
			}
			seen[id] = true
		}
	case QueueReply:
		if !validID(in.ModelID) {
			return fault.Field("body.model_id", "模型标识无效")
		}
		if !validText(in.ModelRevision, 256) || strings.TrimSpace(in.ModelRevision) == "" {
			return fault.Field("body.model_revision", "请提供模型配置版本")
		}
	case MakePrimary, Archive, Restore, Cancel, Reopen:
	default:
		return fault.Field("body.action", "操作无效")
	}
	if (in.Action == QueueReply || in.Action == AddMessage || in.Action == EditMessage || in.Action == ChangeSources || in.Action == Cancel || in.Action == Reopen) && !validID(in.TaskID) {
		return fault.Field("path.task_id", "需要有效的任务 ID")
	}
	return nil
}

func Title(body string) string {
	line, _, _ := strings.Cut(body, "\n")
	title := []rune(strings.TrimSpace(line))
	return string(title[:min(len(title), MaxTitle)])
}

func (p Profile) Check(in Change) error {
	if in.Action == StartDraft && in.BotVersion != p.Version {
		return versionConflict()
	}
	if in.Action == Create {
		return nil
	}
	if in.Action == Edit || in.Action == Archive || in.Action == Restore || in.Action == MakePrimary {
		if p.Version != in.ExpectedVersion {
			return versionConflict()
		}
	}
	if p.IsArchived != (in.Action == Restore) {
		return fault.New(fault.Conflict, "BOT_STATE_CONFLICT", "Bot 状态已变化，请刷新后再试")
	}
	return nil
}

func (t Task) Next(in Change) (string, error) {
	if t.Version != in.ExpectedVersion {
		return "", versionConflict()
	}
	switch {
	case t.Status == Draft && in.Action == Cancel:
		return Cancelled, nil
	case t.Status == Cancelled && in.Action == Reopen:
		return Draft, nil
	case t.Status == Draft && (in.Action == QueueReply || in.Action == AddMessage || in.Action == EditMessage || in.Action == ChangeSources):
		return Draft, nil
	default:
		return "", fault.New(fault.Conflict, "BOT_TASK_STATE_CONFLICT", "当前任务不能执行此操作")
	}
}

func versionConflict() error {
	return fault.New(fault.Conflict, "BOT_VERSION_CONFLICT", "内容已在其他窗口修改，请刷新后再试")
}
