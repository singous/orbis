package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"unicode/utf8"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/internal/identity"

	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
	wsstore "orbis.local/orbis/internal/workspace/postgres"
)

type commentRow struct {
	ID, WorkspaceID, DocumentID, AuthorID, Body string
	Anchor                                      *document.CommentAnchor `gorm:"serializer:json;type:jsonb"`
	ParentID                                    *string
	IsResolved                                  bool
	ResolvedAtMS                                *int64 `gorm:"column:resolved_at_ms"`
	Version                                     int64
	CreatedAtMS                                 int64 `gorm:"column:created_at_ms"`
	UpdatedAtMS                                 int64 `gorm:"column:updated_at_ms"`
}

func (commentRow) TableName() string { return "document_comments" }
func (r commentRow) domain(name string) document.Comment {
	return document.Comment{
		ID:           r.ID,
		WorkspaceID:  r.WorkspaceID,
		DocumentID:   r.DocumentID,
		AuthorID:     r.AuthorID,
		AuthorName:   name,
		Body:         r.Body,
		ParentID:     r.ParentID,
		Anchor:       r.Anchor,
		IsResolved:   r.IsResolved,
		ResolvedAtMS: r.ResolvedAtMS,
		Version:      r.Version,
		CreatedAtMS:  r.CreatedAtMS,
		UpdatedAtMS:  r.UpdatedAtMS,
	}
}
func commentFor(tx *gorm.DB, scope document.DirectoryScope, id, strength string) (commentRow, error) {
	var row commentRow
	q := tx.Where("workspace_id = ? AND document_id = ? AND id = ?", scope.WorkspaceID, scope.DocumentID, id)
	if strength != "" {
		q = q.Clauses(clause.Locking{Strength: strength})
	}
	err := q.Take(&row).Error
	return row, missing(err)
}

// commentAccess freezes membership, collection location, group visibility, and document ancestry.
func commentAccess(ctx context.Context, tx *gorm.DB, scope document.DirectoryScope) error {
	if err := wsstore.RequireLocked(ctx, tx, scope.WorkspaceID, scope.ActorID, workspace.Read); err != nil {
		return err
	}
	var row documentRow
	if err := tx.Where("workspace_id = ? AND id = ?", scope.WorkspaceID, scope.DocumentID).Take(&row).Error; err != nil {
		return missing(err)
	}
	scope.CollectionID = row.CollectionID
	if _, err := collectionFor(tx, scope, "SHARE", true); err != nil {
		return err
	}
	_, err := activeParent(tx, scope, &row.ID)
	return err
}
func commentResult(ctx context.Context, tx *gorm.DB, row commentRow) (document.Comment, error) {
	var user struct{ DisplayName *string }
	err := tx.WithContext(ctx).Table("users").Select("display_name").Where("id=?", row.AuthorID).Take(&user).Error
	return row.domain((identity.User{DisplayName: user.DisplayName}).Name()), err
}

func (r *Repository) Comments(ctx context.Context, query document.CommentList) ([]document.Comment, int64, error) {
	scope, page := query.Scope, query.Page
	items := []document.Comment{}
	var total int64
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := New(tx).Get(ctx, scope.WorkspaceID, scope.DocumentID); err != nil {
			return err
		}
		q := tx.Table("document_comments c").Joins("JOIN users u ON u.id = c.author_id").Where("c.workspace_id = ? AND c.document_id = ?", scope.WorkspaceID, scope.DocumentID)
		if query.OpenAnchors {
			q = q.Where("c.anchor IS NOT NULL AND NOT c.is_resolved")
		}
		if err := q.Count(&total).Error; err != nil {
			return err
		}
		var rows []struct {
			Record      commentRow `gorm:"embedded"`
			DisplayName *string
		}
		if err := q.Select("c.*, u.display_name").Order("c.created_at_ms, c.id").Offset(page.Offset()).Limit(page.Size).Scan(&rows).Error; err != nil {
			return err
		}
		for _, row := range rows {
			items = append(items, row.Record.domain((identity.User{DisplayName: row.DisplayName}).Name()))
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return items, total, err
}

// Read just the selected payloads and climb their ancestors to recover document
// order. All rows are from the same statement snapshot, including concurrent moves.
const orderedCommentBlocks = `WITH RECURSIVE selected AS (
    SELECT block_id, parent_id, position, payload FROM document_block_contents
    WHERE document_id = ? AND valid_to IS NULL AND block_id IN ?
), paths AS (
    SELECT block_id, parent_id, ARRAY[position] AS path FROM selected
    UNION ALL
    SELECT p.block_id, parent.parent_id, parent.position || p.path
    FROM paths p JOIN document_block_versions parent ON parent.block_id = p.parent_id
    WHERE parent.document_id = ? AND parent.valid_to IS NULL AND cardinality(p.path) < ?
)
SELECT s.block_id, s.payload FROM selected s JOIN paths p USING (block_id)
WHERE p.parent_id IS NULL ORDER BY p.path`

// Check every excerpt against the same committed snapshot. A private editor
// draft can contain text that other participants are not allowed to see yet.
func verifyCommentAnchor(tx *gorm.DB, documentID string, anchor *document.CommentAnchor) error {
	ids := make([]string, 0, len(anchor.Parts))
	for _, part := range anchor.Parts {
		ids = append(ids, part.BlockID)
	}
	var rows []blockRow
	if err := tx.Raw(orderedCommentBlocks, documentID, ids, documentID, document.MaxDepth).Scan(&rows).Error; err != nil {
		return err
	}
	type orderedBlock struct {
		order   int
		payload document.Payload
	}
	blocks := make(map[string]orderedBlock, len(rows))
	for i, row := range rows {
		var payload document.Payload
		if err := json.Unmarshal(row.Payload, &payload); err != nil {
			return err
		}
		blocks[row.BlockID] = orderedBlock{order: i, payload: payload}
	}
	var previousEnd [4]int // block, row, cell, character
	for i := range anchor.Parts {
		part := &anchor.Parts[i]
		block, found := blocks[part.BlockID]
		position := [4]int{block.order, 0, 0, part.Start}
		if part.Cell != nil {
			position[1], position[2] = part.Cell.Row, part.Cell.Column
		}
		if !found || slices.Compare(position[:], previousEnd[:]) < 0 || !part.Bind(block.payload) {
			return fault.New(fault.Conflict, "COMMENT_ANCHOR_CHANGED", "选中文字与已提交的正文不一致，请先提交更改或重新选择原文")
		}
		previousEnd = position
		previousEnd[3] += utf8.RuneCountInString(part.Quote)
	}
	return nil
}

func (r *Repository) CreateComment(ctx context.Context, input document.CommentInput) (document.Comment, error) {
	var result document.Comment
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := commentAccess(ctx, tx, input.Scope); err != nil {
			return err
		}
		if input.ParentID != nil {
			if _, err := commentFor(tx, input.Scope, *input.ParentID, ""); err != nil {
				return err
			}
		}
		if input.Anchor != nil {
			if err := verifyCommentAnchor(tx, input.Scope.DocumentID, input.Anchor); err != nil {
				return err
			}
		}
		row := commentRow{
			Anchor:      input.Anchor,
			ID:          uuid.NewString(),
			WorkspaceID: input.Scope.WorkspaceID,
			DocumentID:  input.Scope.DocumentID,
			AuthorID:    input.Scope.ActorID,
			ParentID:    input.ParentID,
			Body:        input.Body,
			Version:     1,
			CreatedAtMS: input.Timestamp,
			UpdatedAtMS: input.Timestamp,
		}
		if err := tx.Create(&row).Error; err != nil {
			return err
		}
		var err error
		result, err = commentResult(ctx, tx, row)
		return err
	})
	return result, err
}
func (r *Repository) UpdateComment(ctx context.Context, change document.CommentChange) (document.Comment, error) {
	var result document.Comment
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := commentAccess(ctx, tx, change.Scope); err != nil {
			return err
		}
		row, err := commentFor(tx, change.Scope, change.CommentID, "NO KEY UPDATE")
		if err != nil {
			return err
		}
		if row.AuthorID != change.Scope.ActorID {
			if change.Body != nil {
				return fault.Denied()
			}
			role, err := wsstore.New(tx).Role(ctx, change.Scope.WorkspaceID, change.Scope.ActorID)
			if err != nil {
				return err
			}
			if !workspace.Allowed(role, workspace.Edit) {
				return fault.Denied()
			}
		}
		if row.Version != change.ExpectedVersion {
			return versionConflict("COMMENT_VERSION_CONFLICT", "评论已变化，请刷新后重试", change.ExpectedVersion, row.Version)
		}
		if row.Version >= document.MaxVersion {
			return fault.New(fault.Conflict, "COMMENT_VERSION_EXHAUSTED", "评论版本号已达到上限")
		}
		if change.Body != nil {
			row.Body = *change.Body
		}
		if change.IsResolved != nil && *change.IsResolved != row.IsResolved {
			row.IsResolved = *change.IsResolved
			row.ResolvedAtMS = nil
			if row.IsResolved {
				row.ResolvedAtMS = &change.Timestamp
			}
		}
		row.Version++
		row.UpdatedAtMS = change.Timestamp
		if err := tx.Model(&commentRow{}).Where("id = ?", row.ID).Updates(map[string]any{
			"body":           row.Body,
			"is_resolved":    row.IsResolved,
			"resolved_at_ms": row.ResolvedAtMS,
			"version":        row.Version,
			"updated_at_ms":  row.UpdatedAtMS,
		}).Error; err != nil {
			return err
		}
		result, err = commentResult(ctx, tx, row)
		return err
	})
	return result, err
}
