package postgres

import (
	"context"

	"orbis.local/orbis/internal/models"
)

func (r *Repository) Record(ctx context.Context, e models.Event) error {
	return r.db.WithContext(ctx).Create(&e).Error
}

// Report returns additive daily buckets. PostgreSQL SUM preserves NULL for unreported metrics.
func (r *Repository) Report(ctx context.Context, a models.Scope, f models.Filter) ([]models.Summary, error) {
	q := r.db.WithContext(ctx).Table("model_usage_events e").Joins("JOIN users u ON u.id=e.actor_id").Where("e.workspace_id=? AND e.created_ms>=? AND e.created_ms<?", a.WorkspaceID, f.From, f.Until)
	if f.ModelID != "" {
		q = q.Where("e.model_id=?", f.ModelID)
	}
	if f.ConnectionID != "" {
		q = q.Where("e.connection_id=?", f.ConnectionID)
	}
	if f.ActorID != "" {
		q = q.Where("e.actor_id=?", f.ActorID)
	}
	if f.Source != "" {
		q = q.Where("e.source=?", f.Source)
	}
	rows := []models.Summary{}
	err := q.Select(`to_char(to_timestamp(e.created_ms / 1000.0) AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,
 e.actor_id, u.display_name AS actor_name, e.connection_id, e.connection_name, e.provider, e.model_id, e.model_name, e.kind, e.source,
 count(*) AS calls, count(*) FILTER(WHERE e.status='success') AS success,
 count(*) FILTER(WHERE e.status='cancelled') AS cancelled, sum(e.duration_ms) AS duration_ms,
 sum(e.first_ms) AS first_ms, count(e.first_ms) AS first_count, sum(e.input_tokens) AS input, sum(e.output_tokens) AS output,
 sum(e.cached_tokens) AS cached, sum(e.audio_ms) AS audio_ms,
 count(*) FILTER(WHERE (e.kind='asr' AND e.audio_ms IS NULL) OR (e.kind<>'asr' AND e.input_tokens IS NULL AND e.output_tokens IS NULL)) AS missing`).
		Group("1,2,3,4,5,6,7,8,9,10").Order("day,actor_id,model_id,source").Scan(&rows).Error
	return rows, err
}
