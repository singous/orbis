//go:build integration

package sheet_test

import (
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/sheet"
	"orbis.local/orbis/tests/testenv"
)

func TestWindowRoundTripWithHiddenSortKeysAndNulls(t *testing.T) {
	f := setup(t)
	d := f.table.Definition
	title, status, date := d.Fields[0].ID, d.Fields[1], d.Fields[2].ID
	var patch []sheet.Patch
	for i := 0; i < 17; i++ {
		values := map[string]any{title: "row"}
		if i%4 != 0 {
			values[status.ID] = status.Options[i%2].ID
		}
		if i%3 != 0 {
			values[date] = float64(i%4 + 1)
		}
		patch = append(patch, sheet.Patch{ID: uuid.NewString(), Values: values})
	}
	f.change(t, patch...)
	// Use a small page so reverse walks cross ties, empty cells and group boundaries.
	for i, sorts := range [][]sheet.Sort{{}, {{FieldID: date, Descending: true}}, {{FieldID: date}}} {
		d.Views[0].FieldIDs = []string{title}
		d.Views[0].Sorts = sorts
		if i == 2 {
			d.Views[0].GroupFieldID = status.ID
		}
		f.table = testenv.Decode[sheet.Sheet](t, f.env.Call(t, "PUT", f.path, f.token, sheet.Update{Version: f.table.Version, Definition: d, Title: f.table.Title}, 200))
		all := f.page(t, "").Items
		if len(all) != len(patch) {
			t.Fatal("full read lost rows")
		}
		const base = "?limit=3&projection=view"
		first := f.page(t, base)
		if first.PreviousCursor != "" || first.NextCursor == "" {
			t.Fatal("unexpected first page boundaries")
		}
		if _, found := first.Items[0].Values[date]; found {
			t.Fatal("hidden sort field returned")
		}
		if _, found := first.Items[0].Values[status.ID]; found != (i == 2) {
			t.Fatal("wrong group projection")
		}
		if i == 0 {
			d.Views[0].Widths = map[string]int{title: 345}
			d.Views[0].RowHeight = 64
			f.table = testenv.Decode[sheet.Sheet](t, f.env.Call(t, "PUT", f.path, f.token, sheet.Update{Version: f.table.Version, Definition: d, Title: f.table.Title}, 200))
		}
		page := first
		var ids []string
		for {
			for _, item := range page.Items {
				ids = append(ids, item.ID)
			}
			if page.NextCursor == "" {
				break
			}
			if len(ids) > len(all) {
				t.Fatal("looping forward")
			}
			page = f.page(t, base+"&cursor="+url.QueryEscape(page.NextCursor))
		}
		if len(ids) != len(all) {
			t.Fatal("partial forward walk")
		}
		for j, r := range all {
			if ids[j] != r.ID {
				t.Fatalf("sort %d: forward order mismatch at %d", i, j)
			}
		}
		var reverse []string
		for {
			for _, item := range slices.Backward(page.Items) {
				reverse = append(reverse, item.ID)
			}
			if page.PreviousCursor == "" {
				break
			}
			if len(reverse) > len(all) {
				t.Fatal("looping backward")
			}
			page = f.page(t, base+"&cursor="+url.QueryEscape(page.PreviousCursor))
		}
		slices.Reverse(reverse)
		if !slices.Equal(ids, reverse) {
			t.Fatalf("sort %d: reverse walk lost or duplicated rows", i)
		}
		f.env.Call(t, "GET", f.path+"/records?cursor="+url.QueryEscape(first.NextCursor), f.token, nil, 422)
	}
	detail := f.page(t, "?record_id="+patch[1].ID)
	if len(detail.Items) != 1 || detail.Items[0].Values[date] != float64(2) || len(detail.Items[0].Values) != 3 {
		t.Fatal("incomplete record detail")
	}
	f.env.Call(t, "GET", f.path+"/records?record_id="+uuid.NewString(), f.token, nil, 404)
	f.env.Call(t, "GET", f.path+"/records?record_id="+patch[1].ID+"&projection=view", f.token, nil, 422)
	f.env.Call(t, "GET", f.path+"/records?projection=bogus", f.token, nil, 422)
}

func TestSearchMatchesLiteralSubstringsAndCounts(t *testing.T) {
	f := setup(t)
	title := f.table.Definition.Fields[0].ID
	for _, value := range []string{`采购审批!%_\ABC`, "采购审批zxabc", "采购单", "其他"} {
		f.change(t, sheet.Patch{ID: uuid.NewString(), Values: map[string]any{title: value}})
	}
	for term, want := range map[string]int{"采购": 3, "采购审批": 2, "ABC": 2, "%": 1, "_": 1, `!%_\`: 1, `\`: 1, "其他": 1} {
		suffix := "?search=" + url.QueryEscape(term)
		page := f.page(t, suffix)
		stats := testenv.Decode[sheet.Stats](t, f.env.Call(t, "GET", f.path+"/stats"+suffix, f.token, nil, 200))
		if len(page.Items) != want || stats.Total != int64(want) {
			t.Fatalf("search %q: got %d rows, %d counted", term, len(page.Items), stats.Total)
		}
	}
}

func TestLocalRankRebalanceAndReceiptRevision(t *testing.T) {
	f := setup(t)
	for range 8 {
		f.change(t, sheet.Patch{ID: uuid.NewString()})
	}
	initial := f.page(t, "").Items
	anchor := initial[5]
	var last string
	for i := 0; i < 30; i++ {
		id := uuid.NewString()
		result := f.change(t, sheet.Patch{ID: id, BeforeID: anchor.ID})
		if result.DataRevision != int64(i+9) || result.OrderRevision != int64(i+1) {
			t.Fatalf("unexpected revisions %+v", result)
		}
		last = id
	}
	items := f.page(t, "").Items
	if items[34].ID != last || items[35].ID != anchor.ID || items[0].Position != initial[0].Position || items[37].Position != initial[7].Position {
		t.Fatal("rebalance changed unrelated ranks or lost insertion order")
	}
	for i := 1; i < len(items); i++ {
		if items[i].Position <= items[i-1].Position {
			t.Fatal("rank collision")
		}
	}
	move := sheet.Changes{OperationID: uuid.NewString(), SchemaVersion: f.table.SchemaVersion, Records: []sheet.Patch{{ID: items[0].ID, Version: 1, AfterID: items[37].ID}}}
	receipt := testenv.Decode[sheet.ChangeResult](t, f.env.Call(t, "POST", f.path+"/changes", f.token, move, 200))
	appended := f.change(t, sheet.Patch{ID: uuid.NewString()})
	retry := testenv.Decode[sheet.ChangeResult](t, f.env.Call(t, "POST", f.path+"/changes", f.token, move, 200))
	if appended.Records[0].Position <= receipt.Records[0].Position || retry.DataRevision != receipt.DataRevision || retry.OrderRevision != receipt.OrderRevision {
		t.Fatal("tail append or retry changed committed order")
	}
}

func TestManualOrderAnchorsResumeAtWindowEdges(t *testing.T) {
	f := setup(t)
	for range 7 {
		f.change(t, sheet.Patch{ID: uuid.NewString()})
	}
	initial := f.page(t, "").Items
	move := f.change(t, sheet.Patch{ID: initial[1].ID, Version: 1, AfterID: initial[3].ID})
	rows := f.page(t, "").Items
	if rows[3].ID != initial[1].ID {
		t.Fatal("missing moved record")
	}
	base := "?projection=view&limit=2&order_revision=" + strconv.FormatInt(move.OrderRevision, 10) + "&anchor_id=" + rows[3].ID + "&anchor_side="
	for side, start := range map[string]int{"before": 1, "at": 3, "after": 4} {
		page := f.page(t, base+side)
		if len(page.Items) != 2 || page.Items[0].ID != rows[start].ID || page.Items[1].ID != rows[start+1].ID || page.NextCursor == "" || page.PreviousCursor == "" {
			t.Fatalf("incorrect %s page: %+v", side, page)
		}
		next := f.page(t, "?projection=view&limit=2&cursor="+url.QueryEscape(page.NextCursor))
		if next.Items[0].ID != rows[start+2].ID {
			t.Fatal("page after anchored window skipped a record")
		}
	}
	for _, params := range []string{base + "before&search=a", base + "other", "?anchor_id=" + rows[0].ID, "?anchor_side=at&order_revision=1&anchor_id=" + uuid.NewString()} {
		f.env.Call(t, "GET", f.path+"/records"+params, f.token, nil, 422)
	}
	f.change(t, sheet.Patch{ID: rows[0].ID, Version: 1, AfterID: rows[3].ID})
	f.env.Call(t, "GET", f.path+"/records"+base+"at", f.token, nil, 422)
}

func TestLongHiddenTextCursorRemainsBounded(t *testing.T) {
	f := setup(t)
	d := f.table.Definition
	title := d.Fields[0].ID
	text := strings.Repeat("采购审批", 2047)
	for _, suffix := range []string{"A", "B", "C"} {
		f.change(t, sheet.Patch{ID: uuid.NewString(), Values: map[string]any{title: text + suffix}})
	}
	d.Views[0].Sorts = []sheet.Sort{{FieldID: title}}
	d.Views[0].FieldIDs = []string{d.Fields[1].ID}
	f.env.Call(t, "PUT", f.path, f.token, sheet.Update{Version: 1, Definition: d, Title: f.table.Title}, 200)
	for _, projection := range []string{"", "&projection=view"} {
		base := "?limit=1" + projection
		first := f.page(t, base)
		if len(first.NextCursor) == 0 || len(first.NextCursor) > sheet.MaxCursorBytes {
			t.Fatal("unusable cursor")
		}
		second := f.page(t, base+"&cursor="+url.QueryEscape(first.NextCursor))
		if second.Items[0].ID == first.Items[0].ID {
			t.Fatal("duplicate long text row")
		}
		back := f.page(t, base+"&cursor="+url.QueryEscape(second.PreviousCursor))
		if back.Items[0].ID != first.Items[0].ID {
			t.Fatal("backward cursor lost boundary")
		}
	}
}

// Hold the last row of a batch so another writer can commit after the first
// identity allocation but before the batch commits.
func TestConcurrentLateAppendDoesNotFallBehindCursor(t *testing.T) {
	f := setup(t)
	last := "ffffffff-ffff-4fff-bfff-ffffffffffff"
	late := "00000000-0000-4000-8000-000000000001"
	f.change(t, sheet.Patch{ID: last})
	hold := f.env.DB.Begin()
	if hold.Error != nil {
		t.Fatal(hold.Error)
	}
	defer hold.Rollback()
	var blocked int
	if err := hold.Raw("SELECT pg_backend_pid() FROM sheet_records WHERE sheet_id=? AND id=? FOR UPDATE", f.table.ID, last).Scan(&blocked).Error; err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	input := sheet.Changes{OperationID: uuid.NewString(), SchemaVersion: 1, Records: []sheet.Patch{{ID: late}, {ID: last, Version: 1}}}
	go func() {
		res, err := f.env.Do("POST", f.path+"/changes", f.token, input)
		if err == nil && res.Status != 200 {
			err = fmt.Errorf("late batch: %d", res.Status)
		}
		done <- err
	}()
	deadline := time.Now().Add(5 * time.Second)
	for {
		var waiting bool
		if err := f.env.DB.Raw("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND ?=ANY(pg_blocking_pids(pid)))", blocked).Scan(&waiting).Error; err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("late writer did not reach the lock barrier")
		}
		time.Sleep(10 * time.Millisecond)
	}
	early := f.change(t, sheet.Patch{ID: uuid.NewString()})
	// Fetch a cursor for the newly committed row by appending one more row
	// while the old batch is still waiting.
	extra := f.change(t, sheet.Patch{ID: uuid.NewString()})
	page := f.page(t, "?limit=2")
	if page.Items[1].ID != early.Records[0].ID || page.NextCursor == "" {
		t.Fatal("did not establish cursor")
	}
	if err := hold.Rollback().Error; err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	after := f.page(t, "?cursor="+url.QueryEscape(page.NextCursor))
	if len(after.Items) != 2 || after.Items[0].ID != extra.Records[0].ID || after.Items[1].ID != late {
		t.Fatalf("lost late append: %+v", after.Items)
	}
	retry := testenv.Decode[sheet.ChangeResult](t, f.env.Call(t, "POST", f.path+"/changes", f.token, input, 200))
	if retry.Records[0].Position != after.Items[1].Position {
		t.Fatal("receipt retained old rank")
	}
}
