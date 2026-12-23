package postgres

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"orbis.local/orbis/internal/bot"
	"orbis.local/orbis/internal/platform/fault"
)

func listRuns(tx *gorm.DB, b *bot.Brief) error {
	stamp, err := bot.Fingerprint(b.Sources, b.UnavailableSources)
	if err != nil {
		stamp = ""
	}
	b.Runs = []bot.Run{}
	// Never return text derived from unavailable or changed reference material.
	return tx.Raw(`SELECT id,task_version,model_name,status,failure,queued_at_ms,finished_at_ms,
        (source_fingerprint<>? AND status='succeeded') AS hidden,
        CASE WHEN source_fingerprint=? THEN reply ELSE '' END AS reply
        FROM bot_runs WHERE task_id=? ORDER BY task_version DESC LIMIT ?`,
		stamp, stamp, b.Task.ID, bot.RunHistory).Scan(&b.Runs).Error
}

func checkRun(ctx context.Context, tx *gorm.DB, w bot.Write, nextVersion int64) error {
	if w.Action == bot.Cancel {
		return tx.Exec(`UPDATE bot_runs SET status='cancelled',finished_at_ms=?
           WHERE task_id=? AND status IN ('queued','running')`, w.Timestamp, w.TaskID).Error
	}
	var active bool
	if err := tx.Raw("SELECT EXISTS(SELECT 1 FROM bot_runs WHERE task_id=? AND status IN ('queued','running'))", w.TaskID).Scan(&active).Error; err != nil {
		return err
	}
	if active {
		return fault.New(fault.Conflict, "BOT_RUN_ACTIVE", "正在处理任务，请先取消或等待完成")
	}
	if w.Action != bot.QueueReply {
		return nil
	}
	if err := w.CheckTarget(); err != nil {
		return err
	}
	brief, err := readBrief(ctx, tx, w.Scope, w.BotID, w.TaskID)
	if err != nil {
		return err
	}
	stamp, err := bot.Fingerprint(brief.Sources, brief.UnavailableSources)
	if err != nil {
		return err
	}
	return tx.Exec(`INSERT INTO bot_runs
        (id,task_id,task_version,model_id,model_name,model_revision,source_fingerprint,status,queued_at_ms,deadline_ms)
        VALUES(?,?,?,?,?,?,?,'queued',?,?)`,
		uuid.NewString(), w.TaskID, nextVersion, w.Target.ID, w.Target.Name, w.Target.Revision, stamp,
		w.Timestamp, w.Timestamp+bot.QueueLifetime.Milliseconds()).Error
}

func (r *Repository) Claim(ctx context.Context, now int64) (*bot.Job, error) {
	var job bot.Job
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Work may already have been billed. Expired invocations become failed
		// records; they are not silently retried by a new worker.
		if err := tx.Exec(`WITH expired AS (
          SELECT id FROM bot_runs WHERE status IN ('queued','running') AND deadline_ms<=?
          ORDER BY deadline_ms,id LIMIT 32 FOR UPDATE SKIP LOCKED
        ) UPDATE bot_runs b SET status='failed',failure='interrupted',finished_at_ms=? FROM expired WHERE b.id=expired.id`, now, now).Error; err != nil {
			return err
		}
		return tx.Raw(`WITH next AS (
          SELECT id FROM bot_runs WHERE status='queued' AND deadline_ms>?
          ORDER BY queued_at_ms,id LIMIT 1 FOR UPDATE SKIP LOCKED
        ) UPDATE bot_runs b SET status='running',deadline_ms=?
        FROM next,bot_tasks t WHERE b.id=next.id AND t.id=b.task_id
        RETURNING b.id,t.workspace_id,t.owner_id AS actor_id,t.bot_id,t.id AS task_id,
                  b.task_version AS version,b.model_id,b.model_revision,b.source_fingerprint`,
			now, now+bot.RunTimeout.Milliseconds()).Scan(&job).Error
	})
	if err != nil || job.ID == "" {
		return nil, err
	}
	return &job, nil
}

func (r *Repository) Active(ctx context.Context, j bot.Job, now int64) (bool, error) {
	var active bool
	err := r.db.WithContext(ctx).Raw(`SELECT EXISTS(
      SELECT 1 FROM bot_runs b
      JOIN bot_tasks t ON t.id=b.task_id AND t.version=b.task_version
      JOIN workspace_members m ON m.workspace_id=t.workspace_id AND m.user_id=t.owner_id
      JOIN users u ON u.id=m.user_id AND u.is_active
      JOIN workspaces w ON w.id=m.workspace_id AND w.is_active
      WHERE b.id=? AND b.status='running' AND b.deadline_ms>? AND t.status='draft'
        AND t.workspace_id=? AND t.owner_id=? AND t.id=?)`,
		j.ID, now, j.WorkspaceID, j.ActorID, j.TaskID).Scan(&active).Error
	return active, err
}

// Finish never holds a transaction over the model call. Cancellation and
// completion contend on the running row. A late response cannot overwrite either.
func (r *Repository) Finish(ctx context.Context, job bot.Job, now int64, text, reason string) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if reason == "" {
			if err := lockMember(ctx, tx, job.Scope); err != nil {
				var problem *fault.Error
				if !errors.As(err, &problem) {
					return err
				}
				reason = "context_unavailable"
			}
		}
		if reason == "" {
			brief, err := readBrief(ctx, tx, job.Scope, job.BotID, job.TaskID)
			if err != nil {
				return err
			}
			stamp, err := bot.Fingerprint(brief.Sources, brief.UnavailableSources)
			if err != nil || stamp != job.SourceFingerprint {
				reason = "source_changed"
			}
			if brief.Task.Version != job.Version || brief.Task.Status != bot.Draft {
				reason = "interrupted"
			}
		}
		if reason != "" {
			return tx.Exec(`UPDATE bot_runs SET status='failed',failure=?,finished_at_ms=?
                  WHERE id=? AND status='running'`, reason, now, job.ID).Error
		}
		return tx.Exec(`UPDATE bot_runs SET status=CASE WHEN deadline_ms>? THEN 'succeeded' ELSE 'failed' END,
                  reply=CASE WHEN deadline_ms>? THEN ? ELSE '' END,
                  failure=CASE WHEN deadline_ms>? THEN '' ELSE 'interrupted' END,finished_at_ms=?
                  WHERE id=? AND status='running'`, now, now, text, now, now, job.ID).Error
	})
}
