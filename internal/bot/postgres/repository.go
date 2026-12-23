// Package postgres implements the workspace-scoped personal Bot store.
package postgres

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"orbis.local/orbis/internal/bot"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/platform/pagination"
	"orbis.local/orbis/internal/workspace"
	wsstore "orbis.local/orbis/internal/workspace/postgres"
)

type Repository struct{ db *gorm.DB }

func New(db *gorm.DB) *Repository { return &Repository{db: db} }

func owned(q *gorm.DB, s bot.Scope) *gorm.DB {
	return q.Where("workspace_id=? AND owner_id=?", s.WorkspaceID, s.ActorID)
}

func missing(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return fault.Missing()
	}
	return err
}

func (r *Repository) read(ctx context.Context, s bot.Scope, fn func(*gorm.DB) error) error {
	// Workers and internal callers may originate from a document-scoped route.
	// A single document grant cannot substitute for current workspace membership.
	ctx = workspace.WithDocumentAccess(ctx, "", "")
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		role, err := wsstore.New(tx).Role(ctx, s.WorkspaceID, s.ActorID)
		if err != nil {
			return err
		}
		if !workspace.Allowed(role, workspace.Read) {
			return fault.Denied()
		}
		return fn(tx)
	}, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
}

func (r *Repository) Profiles(ctx context.Context, s bot.Scope, archived bool, page pagination.Page) ([]bot.Profile, int64, error) {
	var total int64
	profiles := []bot.Profile{}
	err := r.read(ctx, s, func(tx *gorm.DB) error {
		q := owned(tx.Table("bots"), s).Where("is_archived=?", archived)
		if err := q.Count(&total).Error; err != nil {
			return err
		}
		return q.Order("is_primary DESC,updated_at_ms DESC,id").Limit(page.Size).Offset(page.Offset()).Find(&profiles).Error
	})
	return profiles, total, err
}

func getProfile(tx *gorm.DB, s bot.Scope, id string) (bot.Profile, error) {
	var p bot.Profile
	err := owned(tx.Table("bots"), s).Where("id=?", id).Take(&p).Error
	return p, missing(err)
}

func (r *Repository) Profile(ctx context.Context, s bot.Scope, id string) (bot.Profile, error) {
	var p bot.Profile
	err := r.read(ctx, s, func(tx *gorm.DB) error {
		var err error
		p, err = getProfile(tx, s, id)
		return err
	})
	return p, err
}

type operation struct {
	RequestHash   string
	BotID         string
	TaskID        *string
	ResultVersion int64
}

func lookup(tx *gorm.DB, scope bot.Scope, id string) (bot.Receipt, string, error) {
	var row operation
	err := owned(tx.Table("bot_operations"), scope).Where("operation_id=?", id).Take(&row).Error
	return bot.Receipt{BotID: row.BotID, TaskID: row.TaskID, Version: row.ResultVersion}, row.RequestHash, err
}

func (r *Repository) Receipt(ctx context.Context, scope bot.Scope, id string) (bot.Receipt, error) {
	var result bot.Receipt
	err := r.read(ctx, scope, func(tx *gorm.DB) error {
		var err error
		result, _, err = lookup(tx, scope, id)
		return missing(err)
	})
	return result, err
}

// Lock one member before checking receipts or changing the primary Bot.
// The same lock also serializes a role change/removal with this private write.
func lockMember(ctx context.Context, tx *gorm.DB, s bot.Scope) error {
	var member string
	if err := tx.Raw("SELECT user_id FROM workspace_members WHERE workspace_id=? AND user_id=? FOR NO KEY UPDATE", s.WorkspaceID, s.ActorID).Scan(&member).Error; err != nil {
		return err
	}
	if member == "" {
		return fault.Missing()
	}
	if err := wsstore.RequireLocked(ctx, tx, s.WorkspaceID, s.ActorID, workspace.Read); err != nil {
		return err
	}
	return nil
}

func (r *Repository) Apply(ctx context.Context, w bot.Write) (bot.Receipt, error) {
	var result bot.Receipt
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockMember(ctx, tx, w.Scope); err != nil {
			return err
		}
		previous, hash, err := lookup(tx, w.Scope, w.OperationID)
		if err == nil {
			if hash != w.Hash {
				return fault.New(fault.Conflict, "IDEMPOTENCY_CONFLICT", "操作标识已用于其他请求")
			}
			result = previous
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		result, err = apply(ctx, tx, w)
		if err != nil {
			return err
		}
		return tx.Exec(`INSERT INTO bot_operations(workspace_id,owner_id,operation_id,request_hash,bot_id,task_id,result_version,created_at_ms)
            VALUES(?,?,?,?,?,?,?,?)`, w.WorkspaceID, w.ActorID, w.OperationID, w.Hash, result.BotID, result.TaskID, result.Version, w.Timestamp).Error
	})
	if err != nil {
		return bot.Receipt{}, fmt.Errorf("save personal Bot %s: %w", w.Action, err)
	}
	return result, nil
}

func apply(ctx context.Context, tx *gorm.DB, w bot.Write) (bot.Receipt, error) {
	if w.Action == bot.Create {
		id := uuid.NewString()
		err := tx.Exec(`INSERT INTO bots(id,workspace_id,owner_id,name,avatar,role,instructions,is_primary,version,created_at_ms,updated_at_ms)
          VALUES(?,?,?,?,?,?,?,NOT EXISTS(SELECT 1 FROM bots WHERE workspace_id=? AND owner_id=? AND is_primary),1,?,?)`,
			id, w.WorkspaceID, w.ActorID, w.Name, w.Avatar, w.Role, w.Instructions, w.WorkspaceID, w.ActorID, w.Timestamp, w.Timestamp).Error
		return bot.Receipt{BotID: id, Version: 1}, err
	}
	p, err := getProfile(tx, w.Scope, w.BotID)
	if err != nil {
		return bot.Receipt{}, err
	}
	if err := p.Check(w.Change); err != nil {
		return bot.Receipt{}, err
	}
	switch w.Action {
	case bot.Edit:
		p.Name, p.Avatar, p.Role, p.Instructions = w.Name, w.Avatar, w.Role, w.Instructions
	case bot.MakePrimary:
		if !p.IsPrimary {
			if err := owned(tx.Table("bots"), w.Scope).Where("is_primary").Updates(map[string]any{"is_primary": false, "version": gorm.Expr("version+1"), "updated_at_ms": w.Timestamp}).Error; err != nil {
				return bot.Receipt{}, err
			}
		}
		p.IsPrimary = true
	case bot.Archive:
		if err := tx.Exec(`UPDATE bot_runs SET status='cancelled',finished_at_ms=?
            WHERE task_id IN (SELECT id FROM bot_tasks WHERE bot_id=?) AND status IN ('queued','running')`,
			w.Timestamp, p.ID).Error; err != nil {
			return bot.Receipt{}, err
		}
		p.IsArchived, p.IsPrimary = true, false
	case bot.Restore:
		p.IsArchived = false
		var count int64
		if err := owned(tx.Table("bots"), w.Scope).Where("is_primary").Count(&count).Error; err != nil {
			return bot.Receipt{}, err
		}
		p.IsPrimary = count == 0
	default:
		return writeTask(ctx, tx, p, w)
	}
	if err := owned(tx.Table("bots"), w.Scope).Where("id=?", p.ID).Updates(map[string]any{
		"is_archived": p.IsArchived, "is_primary": p.IsPrimary, "version": p.Version + 1, "updated_at_ms": w.Timestamp,
		"name": p.Name, "role": p.Role, "avatar": p.Avatar, "instructions": p.Instructions,
	}).Error; err != nil {
		return bot.Receipt{}, err
	}
	if w.Action == bot.Archive {
		// Promote the first remaining active Bot only when the archived Bot was primary.
		if err := tx.Exec(`UPDATE bots SET is_primary=true,version=version+1,updated_at_ms=?
            WHERE id=(SELECT id FROM bots WHERE workspace_id=? AND owner_id=? AND NOT is_archived ORDER BY updated_at_ms DESC,id LIMIT 1)
            AND NOT EXISTS (SELECT 1 FROM bots WHERE workspace_id=? AND owner_id=? AND is_primary)`,
			w.Timestamp, w.WorkspaceID, w.ActorID, w.WorkspaceID, w.ActorID).Error; err != nil {
			return bot.Receipt{}, err
		}
	}
	return bot.Receipt{BotID: p.ID, Version: p.Version + 1}, nil
}
