//go:build integration

package asset_test

import (
	"testing"

	"github.com/google/uuid"

	docstore "orbis.local/orbis/internal/document/postgres"
	"orbis.local/orbis/tests/testenv"
)

func TestMediaReferencesScopeHistoryAndIdempotency(t *testing.T) {
	env := testenv.New(t)
	owner, wid := env.Owner(t)
	base := "/api/v1/workspaces/" + wid
	root := base + "/assets"
	picture := putFile(
		t,
		env,
		root,
		owner.AccessToken,
		"photo.png",
		"image/png",
		imageBytes(t),
	)
	attachment := putFile(
		t,
		env,
		root,
		owner.AccessToken,
		"guide.txt",
		"text/plain",
		[]byte("guide"),
	)
	collection := testenv.Decode[struct{ ID string }](t, env.Call(
		t,
		"POST",
		base+"/collections",
		owner.AccessToken,
		map[string]any{"title": "Media"},
		201,
	))
	doc := testenv.Decode[struct{ ID string }](t, env.Call(
		t,
		"POST",
		base+"/collections/"+collection.ID+"/documents",
		owner.AccessToken,
		map[string]any{"title": "Media"},
		201,
	))
	path := base + "/documents/" + doc.ID
	block := func(kind string, source any) map[string]any {
		return map[string]any{"id": uuid.NewString(), "type": kind, "props": map[string]any{"source": source, "caption": "caption"}}
	}
	local := func(id string) map[string]any { return map[string]any{"type": "asset", "asset_id": id} }
	external := map[string]any{"type": "external", "url": "https://example.test/video.mp4"}
	blocks := []any{block("image", local(picture.ID)), block("file", local(attachment.ID)), block("video", external), block("audio", nil)}
	body := map[string]any{"operation_id": uuid.NewString(), "expected_version": 1, "title": "Media", "blocks": blocks}
	env.Call(
		t,
		"PUT",
		path+"/content",
		owner.AccessToken,
		body,
		200,
	)
	env.Call(
		t,
		"PUT",
		path+"/content",
		owner.AccessToken,
		body,
		200,
	)
	env.Call(
		t,
		"PUT",
		path+"/content",
		owner.AccessToken,
		map[string]any{"operation_id": uuid.NewString(), "expected_version": 2, "title": "Cleared", "blocks": []any{}},
		200,
	)
	t.Run("batch lookup respects the selected document snapshot", func(t *testing.T) {
		for _, test := range []struct {
			version int64
			visible bool
		}{{2, true}, {3, false}} {
			snapshots := env.DB.Raw(`SELECT document_id AS id, version FROM document_revisions
				WHERE document_id = ? AND version = ?`, doc.ID, test.version)
			got, err := docstore.ReferencedAssetsInSnapshots(t.Context(), env.DB, snapshots, []string{picture.ID, attachment.ID})
			if err != nil {
				t.Fatal(err)
			}
			if got[picture.ID] != test.visible || got[attachment.ID] != test.visible {
				t.Fatalf("unexpected asset references at version %d: %v", test.version, got)
			}
		}
	})
	restored := testenv.Decode[struct {
		Revision struct{ Version int64 }
		Blocks   []any
	}](t, env.Call(
		t,
		"POST",
		path+"/restore",
		owner.AccessToken,
		map[string]any{"operation_id": uuid.NewString(), "expected_version": 3, "source_version": 2},
		200,
	))
	if restored.Revision.Version != 4 || len(restored.Blocks) != 4 {
		t.Fatal("media blocks were not preserved across history restoration")
	}
	env.Call(
		t,
		"GET",
		path+"/blocks?version=2&page_size=2",
		owner.AccessToken,
		nil,
		200,
	)
	for _, test := range []struct {
		block  any
		status int
	}{
		{block("image", local(attachment.ID)), 422},
		{block("image", local(uuid.NewString())), 404},
		{block("image", map[string]any{"type": "external", "url": "file:///etc/passwd"}), 422},
		{block("image", map[string]any{"type": "external", "url": "https://user:secret@example.test/photo.png"}), 422},
		{block("image", map[string]any{"type": "asset", "asset_id": picture.ID, "url": "https://example.test/"}), 422},
	} {
		env.Call(
			t,
			"PUT",
			path+"/content",
			owner.AccessToken,
			map[string]any{"operation_id": uuid.NewString(), "expected_version": 4, "title": "Invalid", "blocks": []any{test.block}},
			test.status,
		)
	}
	other := testenv.Decode[struct{ ID string }](t, env.Call(
		t,
		"POST",
		"/api/v1/workspaces",
		owner.AccessToken,
		map[string]any{"name": "Other"},
		201,
	))
	foreign := putFile(
		t,
		env,
		"/api/v1/workspaces/"+other.ID+"/assets",
		owner.AccessToken,
		"foreign.png",
		"image/png",
		imageBytes(t),
	)
	invalid := env.Call(
		t,
		"PUT",
		path+"/content",
		owner.AccessToken,
		map[string]any{"operation_id": uuid.NewString(), "expected_version": 4, "title": "Foreign", "blocks": []any{block("image", local(foreign.ID))}},
		404,
	)
	if invalid.Code != "ASSET_REFERENCE_NOT_FOUND" {
		t.Fatal("foreign asset was not rejected at the reference boundary")
	}
	unchanged := testenv.Decode[struct {
		Revision struct{ Version int64 }
		Blocks   []any
	}](t, env.Call(
		t,
		"GET",
		path+"/content",
		owner.AccessToken,
		nil,
		200,
	))
	if unchanged.Revision.Version != 4 || len(unchanged.Blocks) != 4 {
		t.Fatal("invalid reference partially changed content")
	}
}

func TestDocumentGuestReinsertsOnlyAssetsFromThisDocumentsHistory(t *testing.T) {
	env := testenv.New(t)
	owner, wid := env.Owner(t)
	guest := env.AddUser(t, "history-editor@example.com")
	base := "/api/v1/workspaces/" + wid
	collection := testenv.Decode[struct{ ID string }](t, env.Call(t, "POST", base+"/collections", owner.AccessToken, map[string]any{"title": "Media history"}, 201))
	newDocument := func(title string) string {
		t.Helper()
		doc := testenv.Decode[struct{ ID string }](t, env.Call(t, "POST", base+"/collections/"+collection.ID+"/documents", owner.AccessToken, map[string]any{"title": title}, 201))
		return base + "/documents/" + doc.ID
	}
	image := func(id string) map[string]any {
		return map[string]any{"id": uuid.NewString(), "type": "image", "props": map[string]any{"source": map[string]any{"type": "asset", "asset_id": id}}}
	}
	write := func(path, token string, version int, blocks []any, want int) {
		t.Helper()
		env.Call(t, "PUT", path+"/content", token, map[string]any{
			"expected_version": version, "operation_id": uuid.NewString(), "title": "Media", "blocks": blocks,
		}, want)
	}

	path := newDocument("Shared")
	otherPath := newDocument("Other document")
	retained := putFile(t, env, base+"/assets", owner.AccessToken, "retained.png", "image/png", imageBytes(t))
	unrelated := putFile(t, env, base+"/assets", owner.AccessToken, "other.png", "image/png", imageBytes(t))
	write(path, owner.AccessToken, 1, []any{image(retained.ID)}, 200)
	write(otherPath, owner.AccessToken, 1, []any{image(unrelated.ID)}, 200)
	env.Call(t, "PUT", path+"/collaborators/"+guest.User.ID, owner.AccessToken, map[string]any{"role": "editor"}, 200)

	write(path, guest.AccessToken, 2, []any{}, 200)
	assetPath := path + "/assets/" + retained.ID + "/content"
	download(t, env, "GET", assetPath+"?version=2", guest.AccessToken, nil, 200)
	download(t, env, "GET", assetPath, guest.AccessToken, nil, 404)
	write(path, guest.AccessToken, 3, []any{image(unrelated.ID)}, 404)
	write(path, guest.AccessToken, 3, []any{image(retained.ID)}, 200)
	download(t, env, "GET", assetPath, guest.AccessToken, nil, 200)
	env.Call(t, "PUT", path+"/collaborators/"+guest.User.ID, owner.AccessToken, map[string]any{"role": "viewer"}, 200)
	write(path, guest.AccessToken, 4, []any{}, 403)
}
