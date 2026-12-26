package postgres

import (
	"encoding/json"
	"errors"

	"gorm.io/gorm"

	"orbis.local/orbis/internal/sheet"
)

// The identity sequence advances by the same stride (migration 34).
const rankStride int64 = 65536

type placement struct {
	anchor string
	before bool
}

type rank struct {
	ID       string
	Position int64
}

// The caller holds the sheet's exclusive schema lock. Find the boundary on
// the right of this gap. A fresh sequence value reserves room at the tail
// without racing a later ordinary append, even across sheets.
func insertRanks(tx *gorm.DB, sheetID string, at placement, ids []string) error {
	var anchor rank
	if err := tx.Table("sheet_records").Select("id, position").Where("sheet_id=? AND id=?", sheetID, at.anchor).Take(&anchor).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return sheet.Conflict()
		}
		return err
	}
	right := anchor.Position
	if !at.before {
		if err := tx.Raw(`SELECT coalesce((SELECT position FROM sheet_records
            WHERE sheet_id=? AND position>? AND id NOT IN ? ORDER BY position,id LIMIT 1),
            nextval('sheet_records_position_seq'))`, sheetID, anchor.Position, ids).Scan(&right).Error; err != nil {
			return err
		}
	}

	// Usually only the predecessor is read. If the gap is exhausted, widen
	// the neighborhood to the left until the dirty suffix fits again.
	for window := 1; ; window *= 2 {
		var left []rank
		if err := tx.Raw(`SELECT id,position FROM sheet_records
            WHERE sheet_id=? AND position<? AND id NOT IN ?
            ORDER BY position DESC,id DESC LIMIT ?`, sheetID, right, ids, window).Scan(&left).Error; err != nil {
			return err
		}
		step := rankStride
		if len(left) == window {
			boundary := left[len(left)-1].Position
			left = left[:len(left)-1]
			step = min(rankStride, (right-boundary)/int64(len(left)+len(ids)+1))
			if step < 1 {
				continue
			}
		}
		updates := make([]rank, 0, len(left)+len(ids))
		for i, id := range ids {
			updates = append(updates, rank{id, right - int64(len(ids)-i)*step})
		}
		for i, r := range left {
			updates = append(updates, rank{r.ID, right - int64(len(ids)+i+1)*step})
		}
		raw, err := json.Marshal(updates)
		if err != nil {
			return err
		}
		return tx.Exec(`UPDATE sheet_records r SET position=p."Position"
            FROM jsonb_to_recordset(?::jsonb) AS p("ID" uuid, "Position" bigint)
            WHERE r.sheet_id=? AND r.id=p."ID" AND r.position<>p."Position"`, string(raw), sheetID).Error
	}
}

func placeRecords(tx *gorm.DB, sheetID string, patches []sheet.Patch, result []sheet.Record) error {
	groups := map[placement][]string{}
	var order []placement
	for _, p := range patches {
		at := placement{p.BeforeID, true}
		if at.anchor == "" {
			at = placement{p.AfterID, false}
		}
		if at.anchor == "" {
			continue
		}
		if len(groups[at]) == 0 {
			order = append(order, at)
		}
		groups[at] = append(groups[at], p.ID)
	}
	if len(order) == 0 {
		return nil
	}
	for _, at := range order {
		if err := insertRanks(tx, sheetID, at, groups[at]); err != nil {
			return err
		}
	}
	ids := make([]string, 0, len(result))
	for _, record := range result {
		ids = append(ids, record.ID)
	}
	var rows []rank
	if err := tx.Table("sheet_records").Select("id,position").Where("sheet_id=? AND id IN ?", sheetID, ids).Find(&rows).Error; err != nil {
		return err
	}
	updatePositions(rows, result)
	return tx.Exec("UPDATE sheet_activity SET order_revision=order_revision+1 WHERE sheet_id=?", sheetID).Error
}

// Identity values are allocated before commit. Another writer can commit a
// larger rank while this transaction is still indexing its batch. Once the
// activity UPDATE has serialized commits, check the tail in a new READ
// COMMITTED snapshot. Only late batches need fresh ranks. No extra lock is
// held over field validation, attachment checks or index updates.
func orderConcurrentAppends(tx *gorm.DB, sheetID string, appended []string, records []sheet.Record) error {
	var first int64
	for _, record := range records {
		if record.ID == appended[0] {
			first = record.Position
			break
		}
	}
	var overtaken bool
	if err := tx.Raw(`SELECT EXISTS (SELECT 1 FROM sheet_records
        WHERE sheet_id=? AND position>? AND id NOT IN ?)`, sheetID, first, appended).Scan(&overtaken).Error; err != nil {
		return err
	}
	if !overtaken {
		return nil
	}
	var moved []rank
	if err := tx.Raw(`WITH fresh AS MATERIALIZED (
        SELECT src.id,nextval('sheet_records_position_seq') AS position FROM sheet_records src
        WHERE src.sheet_id=? AND src.id IN ? ORDER BY src.position,src.id
    ) UPDATE sheet_records r SET position=fresh.position FROM fresh
      WHERE r.sheet_id=? AND r.id=fresh.id RETURNING r.id,r.position`, sheetID, appended, sheetID).Scan(&moved).Error; err != nil {
		return err
	}
	updatePositions(moved, records)
	return nil
}

func updatePositions(rows []rank, records []sheet.Record) {
	positions := make(map[string]int64, len(rows))
	for _, row := range rows {
		positions[row.ID] = row.Position
	}
	for i := range records {
		if position, ok := positions[records[i].ID]; ok {
			records[i].Position = position
		}
	}
}
