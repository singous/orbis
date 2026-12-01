//go:build integration

package document_test

import (
	"crypto/sha256"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/tests/testenv"
)

type comment struct {
	Anchor       *document.CommentAnchor `json:"anchor"`
	ID           string                  `json:"id"`
	Body         string                  `json:"body"`
	AuthorName   string                  `json:"author_name"`
	ParentID     *string                 `json:"parent_id"`
	IsResolved   bool                    `json:"is_resolved"`
	ResolvedAtMS *int64                  `json:"resolved_at_ms"`
	Version      int64                   `json:"version"`
	CreatedAtMS  int64                   `json:"created_at_ms"`
	UpdatedAtMS  int64                   `json:"updated_at_ms"`
}

func documentMember(t *testing.T, f fixture, email, role string) testenv.Session {
	t.Helper()
	user := f.env.AddUser(t, email)
	now := f.env.Clock.Now().UnixMilli()
	if err := f.env.DB.Exec(
		"INSERT INTO workspace_members (workspace_id,user_id,role,created_at_ms,updated_at_ms) VALUES (?,?,?,?,?)",
		f.workspaceID,
		user.User.ID,
		role,
		now,
		now,
	).Error; err != nil {
		t.Fatal(err)
	}
	return user
}
func TestCommentRepliesPermissionsAndResolution(t *testing.T) {
	f := newDocument(t)
	env := f.env
	path := f.path + "/comments"
	viewer := documentMember(t, f, "viewer@example.test", "viewer")
	editor := documentMember(t, f, "editor@example.test", "editor")
	other := documentMember(t, f, "other@example.test", "viewer")
	empty := testenv.Decode[struct{ Items []comment }](t, env.Call(
		t,
		"GET",
		path,
		viewer.AccessToken,
		nil,
		200,
	))
	if empty.Items == nil || len(empty.Items) != 0 {
		t.Fatal("comments should start as an empty array")
	}
	initial := testenv.Decode[comment](t, env.Call(
		t,
		"POST",
		path,
		viewer.AccessToken,
		map[string]any{"body": "  文档讨论  "},
		201,
	))
	if initial.Body != "文档讨论" || initial.ParentID != nil || initial.IsResolved || initial.ResolvedAtMS != nil || initial.Version != 1 {
		t.Fatal("new comment state is incorrect")
	}
	reply := testenv.Decode[comment](t, env.Call(
		t,
		"POST",
		path,
		editor.AccessToken,
		map[string]any{"body": "回复", "parent_id": initial.ID},
		201,
	))
	if reply.ParentID == nil || *reply.ParentID != initial.ID {
		t.Fatal("reply lost its parent")
	}
	patch := path + "/" + initial.ID
	for _, token := range []string{editor.AccessToken, f.session.AccessToken, other.AccessToken} {
		env.Call(
			t,
			"PATCH",
			patch,
			token,
			map[string]any{"expected_version": 1, "body": "overwrite"},
			403,
		)
	}
	env.Call(
		t,
		"PATCH",
		patch,
		other.AccessToken,
		map[string]any{"expected_version": 1, "is_resolved": true},
		403,
	)
	env.Clock.Advance(23 * time.Millisecond)
	resolved := testenv.Decode[comment](t, env.Call(
		t,
		"PATCH",
		patch,
		editor.AccessToken,
		map[string]any{"expected_version": 1, "is_resolved": true},
		200,
	))
	if !resolved.IsResolved || resolved.ResolvedAtMS == nil || *resolved.ResolvedAtMS != env.Clock.Now().UnixMilli() || resolved.CreatedAtMS != initial.CreatedAtMS {
		t.Fatal("resolution timestamp is incorrect")
	}
	reopened := testenv.Decode[comment](t, env.Call(
		t,
		"PATCH",
		patch,
		viewer.AccessToken,
		map[string]any{"expected_version": 2, "body": "作者更新", "is_resolved": false},
		200,
	))
	if reopened.IsResolved || reopened.ResolvedAtMS != nil || reopened.Body != "作者更新" {
		t.Fatal("reopen or author edit failed")
	}
	env.Call(
		t,
		"PATCH",
		"/api/v1/me",
		viewer.AccessToken,
		map[string]any{"expected_version": 1, "display_name": nil},
		200,
	)
	env.Call(
		t,
		"DELETE",
		"/api/v1/workspaces/"+f.workspaceID+"/members/"+viewer.User.ID,
		f.session.AccessToken,
		map[string]any{"expected_version": 1},
		200,
	)
	env.Call(
		t,
		"GET",
		path,
		viewer.AccessToken,
		nil,
		404,
	)
	seen := map[string]comment{}
	for _, suffix := range []string{"?page=1&page_size=1", "?page=2&page_size=1"} {
		page := testenv.Decode[struct {
			Items      []comment
			Pagination struct{ Total int64 }
		}](t, env.Call(
			t,
			"GET",
			path+suffix,
			f.session.AccessToken,
			nil,
			200,
		))
		if len(page.Items) != 1 || page.Pagination.Total != 2 {
			t.Fatal("incorrect comment pagination")
		}
		seen[page.Items[0].ID] = page.Items[0]
	}
	if len(seen) != 2 || seen[initial.ID].AuthorName != "未命名用户" || seen[reply.ID].IsResolved {
		t.Fatal("history, author fallback, or independent reply state is incorrect")
	}
	content := testenv.Decode[struct {
		ContentVersion int64 `json:"content_version"`
	}](t, env.Call(
		t,
		"GET",
		f.path,
		f.session.AccessToken,
		nil,
		200,
	))
	if content.ContentVersion != 1 {
		t.Fatal("comment edits changed document content version")
	}
}

func TestCommentValidationScopeAndArchives(t *testing.T) {
	f := newDocument(t)
	env := f.env
	token := f.session.AccessToken
	path := f.path + "/comments"
	row := testenv.Decode[comment](t, env.Call(
		t,
		"POST",
		path,
		token,
		map[string]any{"body": "original"},
		201,
	))
	second := createNode(t, f, "Second", nil)
	otherPath := nodePath(f, second.ID) + "/comments"
	env.Call(
		t,
		"POST",
		otherPath,
		token,
		map[string]any{"body": "wrong parent", "parent_id": row.ID},
		404,
	)
	env.Call(
		t,
		"PATCH",
		otherPath+"/"+row.ID,
		token,
		map[string]any{"expected_version": 1, "body": "wrong target"},
		404,
	)
	outsider := env.AddUser(t, "outsider@example.test")
	env.Call(
		t,
		"GET",
		path,
		outsider.AccessToken,
		nil,
		404,
	)
	env.Call(
		t,
		"POST",
		path,
		outsider.AccessToken,
		map[string]any{"body": "unauthorized"},
		404,
	)
	for _, body := range []map[string]any{{"body": " "}, {"body": strings.Repeat("界", 10001)}, {"body": "x", "parent_id": "bad"}, {"body": "a\x00b"}} {
		env.Call(
			t,
			"POST",
			path,
			token,
			body,
			422,
		)
	}
	for _, body := range []map[string]any{
		{"expected_version": 1},
		{"expected_version": 1, "body": nil},
		{"expected_version": 1, "is_resolved": nil},
		{"expected_version": 0, "is_resolved": true},
	} {
		env.Call(
			t,
			"PATCH",
			path+"/"+row.ID,
			token,
			body,
			422,
		)
	}
	env.Call(
		t,
		"GET",
		path+"?page_size=101",
		token,
		nil,
		422,
	)
	archiveNode(t, f, f.documentID, true, 200)
	env.Call(
		t,
		"GET",
		path,
		token,
		nil,
		404,
	)
	env.Call(
		t,
		"POST",
		path,
		token,
		map[string]any{"body": "hidden"},
		404,
	)
	env.Call(
		t,
		"PATCH",
		path+"/"+row.ID,
		token,
		map[string]any{"expected_version": 1, "is_resolved": true},
		404,
	)
	archiveNode(t, f, f.documentID, false, 200)
	page := testenv.Decode[struct{ Items []comment }](t, env.Call(
		t,
		"GET",
		path,
		token,
		nil,
		200,
	))
	if len(page.Items) != 1 || page.Items[0].Body != "original" {
		t.Fatal("archive damaged comments")
	}
}

func TestConcurrentCommentUpdates(t *testing.T) {
	f := newDocument(t)
	path := f.path + "/comments"
	token := f.session.AccessToken
	row := testenv.Decode[comment](t, f.env.Call(
		t,
		"POST",
		path,
		token,
		map[string]any{"body": "original"},
		201,
	))
	type outcome struct {
		result testenv.Result
		err    error
	}
	results := make(chan outcome, 2)
	var workers sync.WaitGroup
	for _, body := range []string{"first", "second"} {
		workers.Go(func() {
			result, err := f.env.Do("PATCH", path+"/"+row.ID, token, map[string]any{"expected_version": 1, "body": body})
			results <- outcome{result: result, err: err}
		})
	}
	workers.Wait()
	close(results)
	statuses := map[int]int{}
	for result := range results {
		if result.err != nil {
			t.Fatal(result.err)
		}
		statuses[result.result.Status]++
		if result.result.Status == 409 && result.result.Code != "COMMENT_VERSION_CONFLICT" {
			t.Fatal("wrong conflict code")
		}
	}
	if statuses[200] != 1 || statuses[409] != 1 {
		t.Fatalf("concurrent comment updates: %v", statuses)
	}
}

func TestAnchoredCommentsUseCommittedTextAndDocumentPermissions(t *testing.T) {
	f := newDocument(t)
	first, second := block("A😀"), block("下一段")
	first.Content = append(first.Content, document.TextRun{Text: "重点\n说明", Marks: []string{"bold"}})
	token := f.session.AccessToken
	f.env.Call(t, "PUT", f.path+"/content", token, writeBody(1, uuid.NewString(), "Doc", []document.Block{first, second}), 200)

	path := f.path + "/comments"
	anchor := &document.CommentAnchor{Parts: []document.CommentAnchorPart{
		{BlockID: first.ID, Start: 1, Quote: "😀重点\n说明"},
		{BlockID: second.ID, Quote: "下一"},
	}}
	payload := map[string]any{"body": "请确认", "anchor": anchor}
	guest := f.env.AddUser(t, "quote-viewer@example.test")
	f.env.Call(t, "PUT", f.path+"/collaborators/"+guest.User.ID, token, map[string]any{"role": "viewer"}, 200)
	f.env.Call(t, "POST", path, guest.AccessToken, payload, 403)

	viewer := documentMember(t, f, "workspace-reader@example.test", "viewer")
	posted := testenv.Decode[comment](t, f.env.Call(t, "POST", path, viewer.AccessToken, payload, 201))
	if !reflect.DeepEqual(posted.Anchor, anchor) {
		t.Fatalf("stored anchor = %+v, want %+v", posted.Anchor, anchor)
	}
	f.env.Call(t, "POST", path, token, map[string]any{"body": "普通评论"}, 201)
	f.env.Call(t, "POST", path, token, map[string]any{"body": "回复", "parent_id": posted.ID}, 201)
	f.env.Call(t, "POST", path, token, map[string]any{"body": "回复", "parent_id": posted.ID, "anchor": anchor}, 422)
	listOpen := func() []comment {
		t.Helper()
		return testenv.Decode[struct{ Items []comment }](t, f.env.Call(t, "GET", path+"?open_anchors=true", guest.AccessToken, nil, 200)).Items
	}
	if rows := listOpen(); len(rows) != 1 || !reflect.DeepEqual(rows[0].Anchor, anchor) {
		t.Fatalf("open anchors = %+v", rows)
	}
	f.env.Call(t, "PATCH", path+"/"+posted.ID, token, map[string]any{"expected_version": 1, "is_resolved": true}, 200)
	if rows := listOpen(); len(rows) != 0 {
		t.Fatalf("resolved comment remained highlighted: %+v", rows)
	}
	for _, part := range []document.CommentAnchorPart{
		{BlockID: first.ID, Quote: "私人草稿"},
		{BlockID: first.ID, Start: 2, Quote: "😀"},
		{BlockID: uuid.NewString(), Quote: "下一段"},
	} {
		result := f.env.Call(t, "POST", path, token, map[string]any{"body": "引文不匹配", "anchor": document.CommentAnchor{Parts: []document.CommentAnchorPart{part}}}, 409)
		if result.Code != "COMMENT_ANCHOR_CHANGED" {
			t.Fatalf("wrong error for mismatched quote: %s", result.Code)
		}
	}
	reversed := document.CommentAnchor{Parts: []document.CommentAnchorPart{anchor.Parts[1], anchor.Parts[0]}}
	result := f.env.Call(t, "POST", path, token, map[string]any{"body": "已调序", "anchor": reversed}, 409)
	if result.Code != "COMMENT_ANCHOR_CHANGED" {
		t.Fatalf("out-of-order selection was not rejected: %s", result.Code)
	}
	f.env.Call(t, "PUT", f.path+"/content", token, writeBody(2, uuid.NewString(), "Doc", []document.Block{second}), 200)
	all := testenv.Decode[struct{ Items []comment }](t, f.env.Call(t, "GET", path, token, nil, 200))
	if len(all.Items) != 3 {
		t.Fatalf("failed requests changed comment history: %+v", all.Items)
	}
	for _, item := range all.Items {
		if item.ID == posted.ID && !reflect.DeepEqual(item.Anchor, anchor) {
			t.Fatal("editing the document changed an existing quote")
		}
	}
}

func TestRepeatedCommentQuotePinsSourceAndSurvivesAListRead(t *testing.T) {
	f := newDocument(t)
	b := block("word word")
	token := f.session.AccessToken
	f.env.Call(t, "PUT", f.path+"/content", token, writeBody(1, uuid.NewString(), "Doc", []document.Block{b}), 200)
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte("word word")))
	part := document.CommentAnchorPart{BlockID: b.ID, Start: 5, Quote: "word", SourceHash: digest}
	anchor := document.CommentAnchor{Parts: []document.CommentAnchorPart{part}}
	path := f.path + "/comments"
	post := map[string]any{"body": "second occurrence", "anchor": anchor}
	created := testenv.Decode[comment](t, f.env.Call(t, "POST", path, token, post, 201))
	if created.Anchor == nil || created.Anchor.Parts[0].SourceHash != digest {
		t.Fatalf("original repeated quote was not pinned: %+v", created.Anchor)
	}
	page := testenv.Decode[struct{ Items []comment }](t, f.env.Call(t, "GET", path+"?open_anchors=true", token, nil, 200))
	if len(page.Items) != 1 || !reflect.DeepEqual(created.Anchor, page.Items[0].Anchor) {
		t.Fatal("listed quote did not preserve its source fingerprint")
	}
	// A new occurrence took the old position while the composer was open.
	anchor.Parts[0].Start = 0
	anchor.Parts[0].SourceHash = fmt.Sprintf("%x", sha256.Sum256([]byte("word deadline")))
	b.Content[0].Text = "word revised, word deadline"
	f.env.Call(t, "PUT", f.path+"/content", token, writeBody(2, uuid.NewString(), "Doc", []document.Block{b}), 200)
	f.env.Call(t, "POST", path, token, post, 409)
}
