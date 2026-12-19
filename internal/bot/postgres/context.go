package postgres

import (
	"context"

	"gorm.io/gorm"
	"orbis.local/orbis/internal/bot"
)

// Prepare rechecks the owner, task revision, live source grants and quoted
// blocks in the same snapshot. Only explicitly attached documents participate.
func (r *Repository) Prepare(ctx context.Context, s bot.Scope, botID, taskID string, version int64) (bot.TaskContext, error) {
	var result bot.TaskContext
	err := r.read(ctx, s, func(tx *gorm.DB) error {
		profile, err := getProfile(tx, s, botID)
		if err != nil {
			return err
		}
		brief, err := readBrief(ctx, tx, s, botID, taskID)
		if err != nil {
			return err
		}
		if err := brief.Task.CheckPreview(profile, version); err != nil {
			return err
		}
		result = bot.TaskContext{Task: brief.Task, Role: brief.Role, Instructions: brief.Instructions, Messages: brief.Messages,
			UnavailableSources: brief.UnavailableSources, Materials: make([]bot.Material, 0, len(brief.Sources))}
		for _, source := range brief.Sources {
			material := bot.Material{Source: source, Excerpts: []bot.Excerpt{}}
			err := tx.Raw(`SELECT b.block_id,b.valid_from AS revision,left(b.plain_text,?) AS text,
                       char_length(b.plain_text)>? AS truncated
                FROM document_block_contents b JOIN documents d ON d.id=b.document_id
                WHERE d.workspace_id=? AND d.id=? AND b.parent_id IS NULL
                  AND b.valid_from<=? AND (b.valid_to IS NULL OR b.valid_to>?)
                  AND btrim(b.plain_text)<>''
                ORDER BY b.position,b.block_id LIMIT ?`,
				bot.PreviewRunes, bot.PreviewRunes, s.WorkspaceID, source.ID, source.Version, source.Version, bot.PreviewBlocks).
				Scan(&material.Excerpts).Error
			if err != nil {
				return err
			}
			result.Materials = append(result.Materials, material)
		}
		return nil
	})
	if err != nil {
		return bot.TaskContext{}, err
	}
	return result, nil
}
