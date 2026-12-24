package postgres

import (
	"fmt"
	"slices"
	"strings"

	"gorm.io/gorm"

	"orbis.local/orbis/internal/sheet"
)

// Sorting entire JSON records can spill to disk. Select the page of keys
// first, then fetch the payloads and restore the order on that page only.
func (p plan) pageSQL(t sheet.Sheet, q sheet.Query) (string, []any, sheet.Definition) {
	columns, args, projection := p.columns(t.Definition, q.Projection)
	args = append(args, p.joinArgs...)
	args = append(args, p.args...)
	args = append(args, q.Limit+1)
	keys, order, outer := []string{"r.id"}, []string{}, []string{}
	for i, key := range p.order {
		direction := " ASC"
		if key.desc != p.backward {
			direction = " DESC"
		}
		if p.backward {
			direction += " NULLS FIRST"
		} else {
			direction += " NULLS LAST"
		}
		alias := fmt.Sprintf("k%d", i)
		keys = append(keys, key.expr+" AS "+alias)
		order = append(order, key.expr+direction)
		outer = append(outer, "page."+alias+direction)
	}
	from := " FROM sheet_records r" + p.joins + " WHERE " + p.where + " ORDER BY " + strings.Join(order, ",") + " LIMIT ?"
	if p.order[0].expr == "r.position" {
		// The default order already has a covering keyset index.
		return "SELECT " + columns + from, args, projection
	}
	stmt := "SELECT " + columns + " FROM (SELECT " + strings.Join(keys, ",") + from +
		") page JOIN sheet_records r ON r.sheet_id=? AND r.id=page.id ORDER BY " + strings.Join(outer, ",")
	return stmt, append(args, t.ID), projection
}

// Keep hidden sort keys until cursors are encoded, but do not include them
// in the returned record. The group key is needed to render group headers.
func (p plan) columns(d sheet.Definition, mode string) (string, []any, sheet.Definition) {
	if mode != "view" || len(p.view.FieldIDs) == len(d.Fields) {
		return "r.*", nil, d
	}
	ids := slices.Clone(p.view.FieldIDs)
	if p.view.GroupFieldID != "" && !slices.Contains(ids, p.view.GroupFieldID) {
		ids = append(ids, p.view.GroupFieldID)
	}
	projected := sheet.Definition{}
	for _, f := range d.Fields {
		if slices.Contains(ids, f.ID) {
			projected.Fields = append(projected.Fields, f)
		}
	}
	for _, key := range p.order {
		if key.field != "" && !slices.Contains(ids, key.field) {
			ids = append(ids, key.field)
		}
	}
	if len(ids) == len(d.Fields) {
		return "r.*", nil, projected
	}
	return `r.sheet_id,r.id,r.position,r.version,r.created_by,r.updated_by,r.created_at_ms,r.updated_at_ms,
        COALESCE((SELECT jsonb_object_agg(key,value) FROM jsonb_each(r.values) WHERE key IN ?),'{}'::jsonb) AS values`, []any{ids}, projected
}

// A successful move changes the ordering revision. A client that already
// has the reordered window can resume at its edges without replaying an
// expired cursor or scanning an offset. Resolve the ID in the read snapshot.
func (p *plan) applyAnchor(tx *gorm.DB, t sheet.Sheet, a sheet.OrderAnchor) (bool, error) {
	if a.Revision != t.OrderRevision || p.view.Kind != "grid" || len(p.view.Filters) > 0 || p.order[0].expr != "r.position" {
		return false, sheet.Invalid("手动排序窗口已过期，请刷新列表")
	}
	var anchor struct {
		Position    int64
		HasPrevious bool
	}
	result := tx.Raw(`SELECT r.position,EXISTS(
        SELECT 1 FROM sheet_records l WHERE l.sheet_id=r.sheet_id AND (l.position,l.id)<(r.position,r.id)
        ) AS has_previous FROM sheet_records r WHERE r.sheet_id=? AND r.id=?`, t.ID, a.ID).Scan(&anchor)
	if result.Error != nil {
		return false, result.Error
	}
	if result.RowsAffected == 0 {
		return false, sheet.Invalid("排序参照记录已删除，请刷新列表")
	}
	op := ">="
	switch a.Side {
	case "before":
		op = "<"
		p.backward = true
	case "after":
		op = ">"
	}
	p.where += " AND (r.position,r.id)" + op + "(?,?)"
	p.args = append(p.args, anchor.Position, a.ID)
	return a.Side == "after" || anchor.HasPrevious, nil
}
