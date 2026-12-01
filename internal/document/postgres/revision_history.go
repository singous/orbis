package postgres

import (
	"context"
	"database/sql"

	"gorm.io/gorm"

	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/internal/platform/fault"
)

func (r *Repository) VersionRevisions(ctx context.Context, scope document.DirectoryScope, id, fromID string, before int64, limit int) (document.RevisionHistory, error) {
	result := document.RevisionHistory{Items: []document.Revision{}}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, _, err := readSnapshot(ctx, tx, document.ReadQuery{Scope: scope}); err != nil {
			return err
		}
		version, err := getVersion(tx, scope.DocumentID, id)
		if err != nil {
			return err
		}
		result.ThroughRevision = version.SourceRevision
		if fromID != "" {
			from, err := getVersion(tx, scope.DocumentID, fromID)
			if err != nil {
				return err
			}
			result.AfterRevision = from.SourceRevision
		} else {
			if err := tx.Model(&versionRow{}).Where("document_id=? AND kind='named' AND source_revision<=? AND sequence<?", scope.DocumentID, version.SourceRevision, version.Sequence).Select("COALESCE(MAX(source_revision),0)").Scan(&result.AfterRevision).Error; err != nil {
				return err
			}
		}
		if result.AfterRevision > result.ThroughRevision {
			return fault.Field("query.from_id", "起点需要早于当前版本")
		}
		query := tx.Model(&revisionRow{}).Where("document_id=? AND version>? AND version<=?", scope.DocumentID, result.AfterRevision, result.ThroughRevision)
		if err := query.Count(&result.Total).Error; err != nil {
			return err
		}
		if before > 0 {
			query = query.Where("version<?", before)
		}
		var rows []revisionRow
		if err := query.Order("version DESC").Limit(limit + 1).Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) > limit {
			rows = rows[:limit]
			cursor := rows[len(rows)-1].Version
			result.NextBefore = &cursor
		}
		for _, row := range rows {
			result.Items = append(result.Items, row.domain())
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return result, err
}

func (r *Repository) CompareRevision(ctx context.Context, scope document.DirectoryScope, version int64, after string, limit int) (document.RevisionComparison, error) {
	result := document.RevisionComparison{Items: []document.VersionDifference{}}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, _, err := readSnapshot(ctx, tx, document.ReadQuery{Scope: scope}); err != nil {
			return err
		}
		var row revisionRow
		if err := tx.Where("document_id=? AND version=?", scope.DocumentID, version).Take(&row).Error; err != nil {
			return missing(err)
		}
		result.After = row.domain()
		result.Before = document.Revision{DocumentID: scope.DocumentID, Version: version - 1}
		if version > 1 {
			if err := tx.Where("document_id=? AND version=?", scope.DocumentID, version-1).Take(&row).Error; err != nil {
				return missing(err)
			}
			result.Before = row.domain()
		}
		query := `WITH before AS (SELECT * FROM document_block_contents WHERE document_id=? AND valid_to=?),
   after AS (SELECT * FROM document_block_contents WHERE document_id=? AND valid_from=?)
   SELECT COALESCE(a.block_id,b.block_id) AS block_id,
   CASE WHEN b.block_id IS NULL THEN 'added' WHEN a.block_id IS NULL THEN 'removed' WHEN a.payload IS DISTINCT FROM b.payload THEN 'modified' ELSE 'moved' END AS change,
   a.payload IS DISTINCT FROM b.payload AS content_changed,
   (a.parent_id IS DISTINCT FROM b.parent_id OR a.position IS DISTINCT FROM b.position) AS position_changed,
   left(b.plain_text,?) AS before_text,left(a.plain_text,?) AS after_text
   FROM before b FULL OUTER JOIN after a ON a.block_id=b.block_id
   WHERE (a.block_id IS NULL OR b.block_id IS NULL OR a.parent_id IS DISTINCT FROM b.parent_id OR a.position<>b.position OR a.payload IS DISTINCT FROM b.payload)`
		args := []any{scope.DocumentID, version, scope.DocumentID, version, versionDifferenceTextLimit, versionDifferenceTextLimit}
		if after != "" {
			query += " AND COALESCE(a.block_id,b.block_id)>?"
			args = append(args, after)
		}
		args = append(args, limit+1)
		if err := tx.Raw(query+" ORDER BY COALESCE(a.block_id,b.block_id) LIMIT ?", args...).Scan(&result.Items).Error; err != nil {
			return err
		}
		result.HasMore = len(result.Items) > limit
		if result.HasMore {
			result.Items = result.Items[:limit]
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return result, err
}
