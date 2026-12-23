package postgres

import (
	"context"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"orbis.local/orbis/internal/models"
	"orbis.local/orbis/internal/platform/fault"
)

func (r *Repository) StartCheck(ctx context.Context, a models.Scope, job models.Check) (models.Check, bool, error) {
	var created bool
	err := r.write(ctx, a, func(tx *gorm.DB) error {
		if err := tx.Exec(`DELETE FROM model_checks WHERE (workspace_id,actor_id,id) IN (
 SELECT workspace_id,actor_id,id FROM model_checks WHERE workspace_id=? AND created_ms < ? ORDER BY created_ms LIMIT 200
 )`, a.WorkspaceID, job.CreatedMS-(24*time.Hour).Milliseconds()).Error; err != nil {
			return err
		}
		result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&job)
		created = result.RowsAffected == 1
		return result.Error
	})
	if err != nil || created {
		return job, created, err
	}
	previous, err := r.GetCheck(ctx, a, job.ID)
	if err == nil && (previous.ModelID != job.ModelID || previous.Feature != job.Feature) {
		err = fault.New(fault.Conflict, "MODEL_CHECK_CONFLICT", "操作 ID 已用于其他模型测试")
	}
	return previous, false, err
}

func (r *Repository) GetCheck(ctx context.Context, a models.Scope, id string) (models.Check, error) {
	var job models.Check
	err := r.db.WithContext(ctx).Where("workspace_id=? AND actor_id=? AND id=?", a.WorkspaceID, a.ActorID, id).Take(&job).Error
	return job, missing(err)
}

func (r *Repository) FinishCheck(ctx context.Context, a models.Scope, job models.Check) error {
	return r.db.WithContext(ctx).Where("workspace_id=? AND actor_id=? AND id=? AND status='running'", a.WorkspaceID, a.ActorID, job.ID).Select("status", "message", "result").Updates(&job).Error
}
