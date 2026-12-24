package postgres

import (
	"gorm.io/gorm"

	"orbis.local/orbis/internal/sheet"
)

func actorColumn(kind string) string {
	switch kind {
	case "created_by":
		return "r.created_by"
	case "updated_by":
		return "r.updated_by"
	default:
		return ""
	}
}

func (p plan) countGroups(tx *gorm.DB, f sheet.Field, groups *[]sheet.Group) error {
	// Each distinct option/member has one ordinal. A multi-valued record
	// contributes once to each of its lanes, but only once to the total.
	expr := "c.text_value"
	join := " LEFT JOIN sheet_cells c ON c.sheet_id=r.sheet_id AND c.record_id=r.id AND c.field_id=?"
	args := append([]any{f.ID}, p.args...)
	if actor := actorColumn(f.Kind); actor != "" {
		expr, join, args = actor+"::text", "", p.args
	} else if f.Kind == "rating" {
		expr = "c.number_value::integer::text"
	}
	return tx.Raw("SELECT coalesce("+expr+",'') AS value,count(*) AS count FROM sheet_records r"+
		join+" WHERE "+p.where+" GROUP BY 1", args...).Scan(groups).Error
}
