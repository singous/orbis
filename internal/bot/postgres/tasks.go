package postgres

import (
	"context"
	"errors"
	"slices"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"orbis.local/orbis/internal/bot"
	"orbis.local/orbis/internal/document"
	docstore "orbis.local/orbis/internal/document/postgres"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/platform/pagination"
)

func tasks(tx *gorm.DB, s bot.Scope, botID string) *gorm.DB {
	return owned(tx.Table("bot_tasks"), s).Where("bot_id=?", botID)
}

func (r *Repository) Tasks(ctx context.Context, s bot.Scope, id string, page pagination.Page) ([]bot.Task, int64, error) {
	items := []bot.Task{}
	var count int64
	err := r.read(ctx, s, func(tx *gorm.DB) error {
		if _, err := getProfile(tx, s, id); err != nil {
			return err
		}
		q := tasks(tx, s, id)
		if err := q.Count(&count).Error; err != nil {
			return err
		}
		// The unique (task_id, task_version) index also handles the list view.
		// A new edit returns the item to a draft without exposing old output.
		return q.Select(`id,bot_id,title,status,version,created_at_ms,updated_at_ms,
			(SELECT r.status FROM bot_runs r WHERE r.task_id=bot_tasks.id AND r.task_version=bot_tasks.version) AS run_status`).
			Order("updated_at_ms DESC,id").Offset(page.Offset()).Limit(page.Size).Find(&items).Error
	})
	return items, count, err
}

func (r *Repository) Brief(ctx context.Context, s bot.Scope, id, taskID string) (bot.Brief, error) {
	var brief bot.Brief
	err := r.read(ctx, s, func(tx *gorm.DB) error {
		var err error
		brief, err = readBrief(ctx, tx, s, id, taskID)
		if err != nil {
			return err
		}
		return listRuns(tx, &brief)
	})
	return brief, err
}

func readBrief(ctx context.Context, tx *gorm.DB, s bot.Scope, id, taskID string) (bot.Brief, error) {
	result := bot.Brief{Sources: []bot.Source{}, Messages: []bot.Message{}}
	var row struct {
		Task         bot.Task `gorm:"embedded"`
		Role         string
		Instructions string
	}
	if err := tasks(tx, s, id).Where("id=?", taskID).Take(&row).Error; err != nil {
		return bot.Brief{}, missing(err)
	}
	result.Task, result.Role, result.Instructions = row.Task, row.Role, row.Instructions
	if err := tx.Table("bot_messages").Where("task_id=?", taskID).Order("position").Find(&result.Messages).Error; err != nil {
		return bot.Brief{}, err
	}
	var refs []struct {
		DocumentID     string
		ContentVersion int64
	}
	if err := tx.Table("bot_task_documents").Where("task_id=?", taskID).Order("position").Find(&refs).Error; err != nil {
		return bot.Brief{}, err
	}
	docs := docstore.New(tx)
	for _, ref := range refs {
		d, err := docs.Get(ctx, s.WorkspaceID, ref.DocumentID)
		if err != nil {
			var reason *fault.Error
			if errors.As(err, &reason) && (reason.Kind == fault.NotFound || reason.Kind == fault.Forbidden) {
				result.UnavailableSources++
				continue
			}
			return bot.Brief{}, err
		}
		result.Sources = append(result.Sources, bot.Source{ID: d.ID, Title: d.Title, Version: d.ContentVersion, Changed: d.ContentVersion != ref.ContentVersion})
	}
	return result, nil
}

func writeTask(ctx context.Context, tx *gorm.DB, p bot.Profile, w bot.Write) (bot.Receipt, error) {
	id := w.TaskID
	version := int64(1)
	if w.Action == bot.StartDraft {
		id = uuid.NewString()
		if err := tx.Exec(`INSERT INTO bot_tasks(id,workspace_id,owner_id,bot_id,title,role,instructions,status,version,created_at_ms,updated_at_ms)
       VALUES(?,?,?,?,?,?,?,?,1,?,?)`, id, w.WorkspaceID, w.ActorID, w.BotID, bot.Title(w.Body), p.Role, p.Instructions, bot.Draft, w.Timestamp, w.Timestamp).Error; err != nil {
			return bot.Receipt{}, err
		}
	} else {
		var task bot.Task
		if err := tasks(tx, w.Scope, w.BotID).Where("id=?", id).Take(&task).Error; err != nil {
			return bot.Receipt{}, missing(err)
		}
		next, err := task.Next(w.Change)
		if err != nil {
			return bot.Receipt{}, err
		}
		version = task.Version + 1
		if err := checkRun(ctx, tx, w, version); err != nil {
			return bot.Receipt{}, err
		}
		changes := map[string]any{"version": version, "status": next, "updated_at_ms": w.Timestamp}
		if w.Action == bot.EditMessage {
			update := tx.Exec("UPDATE bot_messages SET body=? WHERE task_id=? AND position=?", w.Body, id, w.Position)
			if update.Error != nil {
				return bot.Receipt{}, update.Error
			}
			if update.RowsAffected == 0 {
				return bot.Receipt{}, fault.Missing()
			}
			if w.Position == 1 {
				changes["title"] = bot.Title(w.Body)
			}
		}
		if err := tasks(tx, w.Scope, w.BotID).Where("id=?", id).Updates(changes).Error; err != nil {
			return bot.Receipt{}, err
		}
	}
	if w.Action == bot.StartDraft || w.Action == bot.AddMessage {
		var n int64
		if err := tx.Table("bot_messages").Where("task_id=?", id).Count(&n).Error; err != nil {
			return bot.Receipt{}, err
		}
		if n >= bot.MaxMessages {
			return bot.Receipt{}, fault.Field("body.body", "单个任务最多保存 40 条消息")
		}
		if err := tx.Exec("INSERT INTO bot_messages(task_id,position,body,created_at_ms) VALUES(?,?,?,?)", id, n+1, w.Body, w.Timestamp).Error; err != nil {
			return bot.Receipt{}, err
		}
	}
	if w.Action == bot.StartDraft || w.Action == bot.ChangeSources {
		if err := saveSources(ctx, tx, w.Scope, id, w.DocumentIDs); err != nil {
			return bot.Receipt{}, err
		}
	}
	return bot.Receipt{BotID: p.ID, TaskID: &id, Version: version}, nil
}

// Lock all referenced directories in stable order before resolving current
// titles/versions. Never request document edit rights just to reference a source.
func saveSources(ctx context.Context, tx *gorm.DB, s bot.Scope, id string, ids []string) error {
	if err := tx.Exec("DELETE FROM bot_task_documents WHERE task_id=?", id).Error; err != nil {
		return err
	}
	if len(ids) == 0 {
		return nil
	}

	var collections []string
	if err := tx.Table("documents").Where("workspace_id=? AND id IN ?", s.WorkspaceID, ids).Distinct("collection_id").Order("collection_id").Pluck("collection_id", &collections).Error; err != nil {
		return err
	}
	for _, cid := range collections {
		if _, err := docstore.LockSnapshotCollection(ctx, tx, document.DirectoryScope{WorkspaceID: s.WorkspaceID, CollectionID: cid}); err != nil {
			return err
		}
	}
	docs := docstore.New(tx)
	for i, did := range ids {
		d, err := docs.Get(ctx, s.WorkspaceID, did)
		if err != nil {
			return err
		}
		if !slices.Contains(collections, d.CollectionID) {
			return fault.Missing()
		}
		if err := tx.Exec("INSERT INTO bot_task_documents(task_id,document_id,position,content_version) VALUES(?,?,?,?)", id, did, i+1, d.ContentVersion).Error; err != nil {
			return err
		}
	}
	return nil
}
