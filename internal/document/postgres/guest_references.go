package postgres

import (
	"context"
	"encoding/json"

	"gorm.io/gorm"

	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

func requireGuestReferences(ctx context.Context, tx *gorm.DB, scope document.DirectoryScope, ids []string, boards []document.BoardReference, sheets []document.SheetReference) error {
	if workspace.DocumentAccess(ctx).ID == "" || (len(ids) == 0 && len(boards) == 0 && len(sheets) == 0) {
		return nil
	}
	var members int64
	if err := tx.Table("workspace_members").Where("workspace_id=? AND user_id=?", scope.WorkspaceID, scope.ActorID).Count(&members).Error; err != nil {
		return err
	}
	if members > 0 {
		return nil
	}
	if len(boards) > 0 || len(sheets) > 0 {
		// 嵌入的画板和独立数据表由来源管理。仅有本篇文档权限时可保留或移除已有引用。
		var rows []struct{ Payload json.RawMessage }
		if err := tx.Table(blockContentTable).Select("payload").Where("document_id=? AND valid_to IS NULL AND payload->>'type' IN ('board','data_table')", scope.DocumentID).Find(&rows).Error; err != nil {
			return err
		}
		existing := make([]document.Block, 0, len(rows))
		for _, row := range rows {
			var block document.Block
			if err := json.Unmarshal(row.Payload, &block); err != nil {
				return err
			}
			existing = append(existing, block)
		}
		knownBoards := map[string]bool{}
		for _, ref := range document.BoardReferences(existing) {
			knownBoards[ref.Key()] = true
		}
		for _, ref := range boards {
			if !knownBoards[ref.Key()] {
				return fault.Denied()
			}
		}
		knownSheets := map[document.SheetReference]bool{}
		for _, ref := range document.SheetReferences(existing) {
			knownSheets[ref] = true
		}
		for _, ref := range sheets {
			if !knownSheets[ref] {
				return fault.Denied()
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var current documentRow
	if err := tx.Where("id=? AND workspace_id=?", scope.DocumentID, scope.WorkspaceID).Take(&current).Error; err != nil {
		return missing(err)
	}
	// Document guests can read renderer references from every retained committed version.
	visible, err := referencedAssetIDsInRange(ctx, tx, current.ID, 1, current.ContentVersion, ids)
	if err != nil {
		return err
	}
	var own []string
	if err := tx.Table("assets").Where("id IN ? AND workspace_id=? AND owner_id=?", ids, scope.WorkspaceID, scope.ActorID).Pluck("id", &own).Error; err != nil {
		return err
	}
	for _, id := range own {
		visible[id] = true
	}
	for _, id := range ids {
		if !visible[id] {
			return fault.Missing()
		}
	}
	return nil
}
