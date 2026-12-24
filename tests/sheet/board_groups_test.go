//go:build integration

package sheet_test

import (
	"net/url"
	"slices"
	"testing"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/sheet"
	"orbis.local/orbis/tests/testenv"
)

func TestBoardGroupMembershipOrderAndPagination(t *testing.T) {
	f := setup(t)
	d := f.table.Definition
	labels := d.Fields[1]
	labels.Kind = "multi_select"
	d.Fields[1] = labels
	a, b := labels.Options[0].ID, labels.Options[1].ID
	people := sheet.Field{ID: uuid.NewString(), Name: "People", Kind: "person"}
	flag := sheet.Field{ID: uuid.NewString(), Name: "Flag", Kind: "checkbox"}
	rating := sheet.Field{ID: uuid.NewString(), Name: "Stars", Kind: "rating"}
	creator := sheet.Field{ID: uuid.NewString(), Name: "Author", Kind: "created_by"}
	d.Fields = append(d.Fields, people, flag, rating, creator)
	board := d.Views[0]
	board.ID = uuid.NewString()
	board.Kind = "kanban"
	board.GroupFieldID = labels.ID
	board.GroupOrder = []string{b, "", a}
	d.Views = append(d.Views, board)
	save := func() {
		t.Helper()
		f.table = testenv.Decode[sheet.Sheet](t, f.env.Call(t, "PUT", f.path, f.token, sheet.Update{Version: f.table.Version, Definition: d, Title: f.table.Title}, 200))
	}
	save()
	empty := f.change(t, sheet.Patch{ID: uuid.NewString()}).Records[0]
	owner := *empty.CreatedBy
	first, second := uuid.NewString(), uuid.NewString()
	f.change(t,
		sheet.Patch{ID: first, Values: map[string]any{labels.ID: []string{a, b, a}, people.ID: []string{owner}, flag.ID: false, rating.ID: 0}},
		sheet.Patch{ID: second, Values: map[string]any{labels.ID: []string{b}, flag.ID: true, rating.ID: 5}},
	)
	read := func(groups map[string]int64) {
		t.Helper()
		path := "?view=" + board.ID
		stats := testenv.Decode[sheet.Stats](t, f.env.Call(t, "GET", f.path+"/stats"+path, f.token, nil, 200))
		if stats.Total != 3 || len(stats.Groups) != len(groups) {
			t.Fatalf("wrong totals for %s: %+v", d.Views[1].GroupFieldID, stats)
		}
		for _, g := range stats.Groups {
			if groups[g.Value] != g.Count {
				t.Fatalf("counts: %+v; want %+v", stats, groups)
			}
			var ids []string
			cursor := ""
			for {
				page := f.page(t, path+"&projection=view&limit=1&group="+url.QueryEscape(g.Value)+"&cursor="+url.QueryEscape(cursor))
				if len(page.Items) != 1 || slices.Contains(ids, page.Items[0].ID) {
					t.Fatalf("incorrect page in column %q", g.Value)
				}
				if _, ok := page.Items[0].Values[d.Views[1].GroupFieldID]; !ok {
					t.Fatal("projection omitted grouping key")
				}
				ids = append(ids, page.Items[0].ID)
				cursor = page.NextCursor
				if cursor == "" {
					break
				}
			}
			if int64(len(ids)) != g.Count {
				t.Fatalf("column %q returned %d rows, expected %d", g.Value, len(ids), g.Count)
			}
		}
	}
	read(map[string]int64{a: 1, b: 2, "": 1})
	firstPage := f.page(t, "?view="+board.ID+"&limit=1&group="+b)
	d.Views[1].GroupOrder = []string{"", a, b}
	save()
	stored := testenv.Decode[sheet.Sheet](t, f.env.Call(t, "GET", f.path, f.token, nil, 200))
	if !slices.Equal(stored.Definition.Views[1].GroupOrder, d.Views[1].GroupOrder) || len(stored.Definition.Views[0].GroupOrder) > 0 || stored.Definition.Fields[1].Options[0].ID != a {
		t.Fatal("reordering changed options or leaked to another view")
	}
	f.page(t, "?view="+board.ID+"&group="+b+"&cursor="+url.QueryEscape(firstPage.NextCursor))
	for _, tc := range []struct {
		field  string
		counts map[string]int64
	}{
		{people.ID, map[string]int64{owner: 1, "": 2}},
		{flag.ID, map[string]int64{"true": 1, "false": 1, "": 1}},
		{rating.ID, map[string]int64{"0": 1, "5": 1, "": 1}},
		{creator.ID, map[string]int64{owner: 3}},
	} {
		d.Views[1].GroupFieldID = tc.field
		d.Views[1].GroupOrder = nil
		save()
		read(tc.counts)
	}
	d.Views[1].GroupFieldID = labels.ID
	d.Views[1].Filters = []sheet.Filter{{FieldID: labels.ID, Operator: "contains", Value: a}}
	save()
	stats := testenv.Decode[sheet.Stats](t, f.env.Call(t, "GET", f.path+"/stats?view="+board.ID, f.token, nil, 200))
	if stats.Total != 1 || len(stats.Groups) != 2 {
		t.Fatalf("membership filter: %+v", stats)
	}
	invalid := func() {
		f.env.Call(t, "PUT", f.path, f.token, sheet.Update{Version: f.table.Version, Title: f.table.Title, Definition: d}, 422)
	}
	d.Views[1].GroupOrder = []string{a, a}
	invalid()
	d.Views[1].GroupOrder = []string{uuid.NewString()}
	invalid()
	d.Views[1].GroupOrder = nil
	d.Views[1].GroupFieldID = d.Fields[0].ID
	invalid()
}
