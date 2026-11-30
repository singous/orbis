package postgres

import (
	"context"

	"gorm.io/gorm"

	"orbis.local/orbis/internal/document"
)

// 在线状态存于共享数据库，多副本连接可以看到同一份名单。
func (r *Repository) TouchPresence(ctx context.Context, scope document.DirectoryScope, session string, position document.PresencePosition, now int64) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, _, err := readSnapshot(ctx, tx, document.ReadQuery{Scope: scope}); err != nil {
			return err
		}
		if position.BlockID != nil {
			var count int64
			if err := tx.Table("document_block_versions").Where("document_id=? AND block_id=? AND valid_to IS NULL", scope.DocumentID, *position.BlockID).Count(&count).Error; err != nil {
				return err
			}
			if count == 0 {
				position.BlockID = nil
				position.Cursor = ""
			}
		}
		if err := tx.Exec("DELETE FROM document_presence WHERE expires_at_ms<=?", now).Error; err != nil {
			return err
		}
		return tx.Exec(`INSERT INTO document_presence(session_id,document_id,user_id,block_id,cursor,editing,expires_at_ms)
   VALUES(?,?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET block_id=EXCLUDED.block_id,cursor=EXCLUDED.cursor,editing=EXCLUDED.editing,expires_at_ms=EXCLUDED.expires_at_ms`,
			session, scope.DocumentID, scope.ActorID, position.BlockID, position.Cursor, position.Editing, now+document.PresenceLifetime.Milliseconds()).Error
	})
}

func (r *Repository) ListPresence(ctx context.Context, scope document.DirectoryScope, now int64) ([]document.Presence, error) {
	items := []document.Presence{}
	if _, err := r.Get(ctx, scope.WorkspaceID, scope.DocumentID); err != nil {
		return nil, err
	}
	err := r.db.WithContext(ctx).Raw(`SELECT p.session_id,p.user_id,COALESCE(NULLIF(u.display_name,''),'未命名用户') AS user_name,
  b.block_id,CASE WHEN b.block_id IS NOT NULL THEN p.cursor ELSE '' END AS cursor,p.editing FROM document_presence p JOIN users u ON u.id=p.user_id
  LEFT JOIN document_block_versions b ON b.document_id=p.document_id AND b.block_id=p.block_id AND b.valid_to IS NULL
  WHERE p.document_id=? AND p.expires_at_ms>? ORDER BY p.user_id,p.session_id`, scope.DocumentID, now).Scan(&items).Error
	return items, err
}

func (r *Repository) RemovePresence(ctx context.Context, scope document.DirectoryScope, session string) error {
	return r.db.WithContext(ctx).Exec("DELETE FROM document_presence WHERE session_id=? AND document_id=? AND user_id=?", session, scope.DocumentID, scope.ActorID).Error
}
