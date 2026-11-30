package postgres

import (
	"context"

	"gorm.io/gorm"

	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

func documentRole(ctx context.Context, db *gorm.DB, wid, actor string, lock bool) (string, error) {
	scope := workspace.DocumentAccess(ctx)
	did := scope.ID
	if did == "" {
		return "", fault.Missing()
	}
	query := `SELECT c.role FROM document_collaborators c JOIN documents d ON d.id=c.document_id
 JOIN workspaces w ON w.id=d.workspace_id AND w.is_active JOIN users u ON u.id=c.user_id AND u.is_active
 WHERE c.document_id=? AND d.workspace_id=? AND c.user_id=? AND d.archived_at_ms IS NULL`
	if lock {
		query += " FOR SHARE OF c"
	}
	var rows []struct{ Role string }
	if err := db.WithContext(ctx).Raw(query, did, wid, actor).Scan(&rows).Error; err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return "", fault.Missing()
	}
	if !workspace.Allowed(rows[0].Role, scope.Permission) {
		return "", fault.Denied()
	}
	return rows[0].Role, nil
}
