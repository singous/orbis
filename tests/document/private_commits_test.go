//go:build integration

package document_test

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/collaborator"
	"orbis.local/orbis/internal/document"
	docstore "orbis.local/orbis/internal/document/postgres"
	"orbis.local/orbis/tests/testenv"
)

func TestPrivateCommitIncludesOnlySubmittedChangesAndOneTitleRevision(t *testing.T) {
	f, engine, blocks, base := collaborationFixture(t)
	guest := f.env.AddUser(t, "collaborator@example.com")
	f.env.Call(t, "PUT", f.path+"/collaborators/"+guest.User.ID, f.session.AccessToken, map[string]any{"role": "editor"}, 200)
	f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 200)
	f.env.Call(t, "GET", "/api/v1/workspaces/"+f.workspaceID+"/collections", guest.AccessToken, nil, 404)
	left := copyBlocks(t, blocks)
	left[0].Content[0].Text = "Owner completed paragraph"
	right := copyBlocks(t, blocks)
	right[1].Content[0].Text = "Guest completed paragraph"
	first := generatedUpdate(t, engine, base, left)
	first.Commit = true
	first.TitleChange = &document.CollaborationTitleChange{Base: "Initial", Title: "Reviewed"}
	saved := testenv.Decode[document.CollaborationResult](t, f.env.Call(t, "POST", f.path+"/collaboration/updates", f.session.AccessToken, first, 200))
	if saved.ContentVersion != 3 {
		t.Fatalf("title and body made multiple revisions: %+v", saved)
	}
	second := generatedUpdate(t, engine, base, right)
	second.Commit = true
	f.env.Call(t, "POST", f.path+"/collaboration/updates", guest.AccessToken, second, 200)
	current := testenv.Decode[content](t, f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 200))
	if current.Revision.Version != 4 || current.Revision.Title != "Reviewed" || current.Blocks[0].Content[0].Text != left[0].Content[0].Text || current.Blocks[1].Content[0].Text != right[1].Content[0].Text {
		t.Fatalf("commits did not merge: %+v", current)
	}
	f.env.Call(t, "POST", f.path+"/collaboration/updates", guest.AccessToken, second, 200)
	comparison := testenv.Decode[struct{ Items []document.VersionDifference }](t, f.env.Call(t, "GET", f.path+"/revisions/4/compare", guest.AccessToken, nil, 200))
	if len(comparison.Items) != 1 || comparison.Items[0].BlockID != blocks[1].ID {
		t.Fatalf("guest commit included owner changes: %+v", comparison)
	}
	var revision struct{ AuthorID string }
	if err := f.env.DB.Table("document_revisions").Where("document_id=? AND version=4", f.documentID).Take(&revision).Error; err != nil {
		t.Fatal(err)
	}
	if revision.AuthorID != guest.User.ID {
		t.Fatal("commit author was lost")
	}
	f.env.Clock.Advance(10 * time.Minute)
	if err := docstore.New(f.env.DB).CaptureAutomatic(t.Context(), f.documentID, f.env.Clock.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	if len(versionList(t, f).Items) != 0 {
		t.Fatal("manual commits produced timed versions")
	}
}

func TestDocumentInvitationsApprovalResetAndRevocation(t *testing.T) {
	f := newDocument(t)
	guest := f.env.AddUser(t, "private-guest@example.com")
	outsider := f.env.AddUser(t, "outsider@example.com")
	create := map[string]any{"role": "editor", "require_approval": true, "expected_version": 0, "reset": false}
	link := testenv.Decode[collaborator.Link](t, f.env.Call(t, "PUT", f.path+"/invitation-link", f.session.AccessToken, create, 200))
	joinPath := "/api/v1" + link.Path + "/join"
	joined := testenv.Decode[collaborator.Joined](t, f.env.Call(t, "POST", joinPath, guest.AccessToken, nil, 200))
	if joined.Status != "pending" {
		t.Fatal("approval was bypassed")
	}
	f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 404)
	list := testenv.Decode[collaborator.Management](t, f.env.Call(t, "GET", f.path+"/collaborators", f.session.AccessToken, nil, 200))
	if len(list.Requests) != 1 || list.Requests[0].ID != guest.User.ID {
		t.Fatalf("request missing: %+v", list)
	}
	f.env.Call(t, "POST", f.path+"/join-requests/"+guest.User.ID+"/decision", f.session.AccessToken, map[string]any{"approve": true, "expected_version": list.Requests[0].Version}, 200)
	f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 200)
	list = testenv.Decode[collaborator.Management](t, f.env.Call(t, "GET", f.path+"/collaborators", f.session.AccessToken, nil, 200))
	if len(list.Members) != 1 || len(list.Requests) != 0 {
		t.Fatalf("approved collaborator missing: %+v", list)
	}
	f.env.Call(t, "GET", f.path+"/collaborators", guest.AccessToken, nil, 403)
	f.env.Call(t, "POST", joinPath, outsider.AccessToken, nil, 200)
	stale := testenv.Decode[collaborator.Management](t, f.env.Call(t, "GET", f.path+"/collaborators", f.session.AccessToken, nil, 200)).Requests[0]
	create["expected_version"] = link.Version
	create["reset"] = true
	reset := testenv.Decode[collaborator.Link](t, f.env.Call(t, "PUT", f.path+"/invitation-link", f.session.AccessToken, create, 200))
	if reset.Path == link.Path {
		t.Fatal("reset reused invitation")
	}
	f.env.Call(t, "POST", joinPath, outsider.AccessToken, nil, 404)
	f.env.Call(t, "POST", f.path+"/join-requests/"+stale.ID+"/decision", f.session.AccessToken, map[string]any{"approve": true, "expected_version": stale.Version}, 409)
	newJoin := "/api/v1" + reset.Path + "/join"
	f.env.Call(t, "POST", newJoin, outsider.AccessToken, nil, 200)
	denied := testenv.Decode[collaborator.Management](t, f.env.Call(t, "GET", f.path+"/collaborators", f.session.AccessToken, nil, 200)).Requests[0]
	f.env.Call(t, "POST", f.path+"/join-requests/"+denied.ID+"/decision", f.session.AccessToken, map[string]any{"approve": false, "expected_version": denied.Version}, 200)
	if got := testenv.Decode[collaborator.Joined](t, f.env.Call(t, "POST", newJoin, outsider.AccessToken, nil, 200)); got.Status != "rejected" {
		t.Fatal("checking a rejected application reopened it")
	}
	f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 200)
	f.env.Call(t, "DELETE", f.path+"/collaborators/"+guest.User.ID, f.session.AccessToken, nil, 200)
	f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 404)
	f.env.Call(t, "GET", "/api/v1/collaborating-documents/"+f.documentID, outsider.AccessToken, nil, 404)
}

func TestDocumentInvitationRoleAssignmentAndLinkVersion(t *testing.T) {
	f := newDocument(t)
	guest := f.env.AddUser(t, "invited-editor@example.com")
	manager := f.session.AccessToken
	membersPath := f.path + "/collaborators"
	memberPath := membersPath + "/" + guest.User.ID
	linkPath := f.path + "/invitation-link"

	empty := testenv.Decode[collaborator.Management](t, f.env.Call(t, "GET", membersPath, manager, nil, 200))
	if empty.Link != nil || empty.Members == nil || empty.Requests == nil {
		t.Fatalf("unexpected initial management state: %+v", empty)
	}
	f.env.Call(t, "PUT", linkPath, manager, collaborator.LinkChange{Role: "viewer", ExpectedVersion: 1}, 409)
	link := testenv.Decode[collaborator.Link](t, f.env.Call(t, "PUT", linkPath, manager, collaborator.LinkChange{Role: "viewer"}, 200))
	f.env.Call(t, "PUT", linkPath, manager, collaborator.LinkChange{Role: "editor", Reset: true, ExpectedVersion: 0}, 409)

	f.env.Call(t, "PUT", memberPath, manager, map[string]string{"role": "editor"}, 200)
	joined := testenv.Decode[collaborator.Joined](t, f.env.Call(t, "POST", "/api/v1"+link.Path+"/join", guest.AccessToken, nil, 200))
	if joined.Status != "joined" || joined.Role != "editor" {
		t.Fatalf("viewer invitation changed the existing editor role: %+v", joined)
	}
	f.env.Call(t, "PUT", memberPath, manager, map[string]string{"role": "viewer"}, 200)
	list := testenv.Decode[collaborator.Management](t, f.env.Call(t, "GET", membersPath, manager, nil, 200))
	if len(list.Members) != 1 || list.Members[0].Role != "viewer" {
		t.Fatalf("explicit role update was lost: %+v", list.Members)
	}
	if link.Version != 1 || list.Link == nil || *list.Link != link {
		t.Fatalf("stale update changed the invitation link: created=%+v listed=%+v", link, list.Link)
	}
	editorLink := testenv.Decode[collaborator.Link](t, f.env.Call(t, "PUT", linkPath, manager, collaborator.LinkChange{Role: "editor", ExpectedVersion: link.Version}, 200))
	f.env.Call(t, "POST", "/api/v1"+editorLink.Path+"/join", guest.AccessToken, nil, 200)
	access := testenv.Decode[collaborator.Access](t, f.env.Call(t, "GET", "/api/v1/collaborating-documents/"+f.documentID, guest.AccessToken, nil, 200))
	if access.Role != "editor" {
		t.Fatalf("upgraded role was not persisted: %+v", access)
	}
}

func TestDocumentDirectInvitationAndRevisionWindow(t *testing.T) {
	f := newDocument(t)
	guest := f.env.AddUser(t, "reader@example.com")
	users := testenv.Decode[struct{ Items []collaborator.User }](t, f.env.Call(t, "GET", f.path+"/collaborator-users?q=reader%40example.com", f.session.AccessToken, nil, 200))
	if len(users.Items) != 1 || users.Items[0].ID != guest.User.ID {
		t.Fatal("account lookup failed")
	}
	f.env.Call(t, "PUT", f.path+"/collaborators/"+guest.User.ID, f.session.AccessToken, map[string]any{"role": "viewer"}, 200)
	f.env.Call(t, "GET", f.path+"/content", guest.AccessToken, nil, 200)
	f.env.Call(t, "POST", f.path+"/collaboration", guest.AccessToken, nil, 403)
	makeVersion := func(revision int64) document.Version {
		return testenv.Decode[document.Version](t, f.env.Call(t, "POST", f.path+"/versions", f.session.AccessToken, map[string]any{"operation_id": uuid.NewString(), "source_revision": revision, "name": "Named", "description": ""}, 201))
	}
	start := makeVersion(1)
	another := makeVersion(1)
	empty := testenv.Decode[struct{ Total int64 }](t, f.env.Call(t, "GET", f.path+"/versions/"+another.ID+"/revisions", guest.AccessToken, nil, 200))
	if empty.Total != 0 {
		t.Fatal("naming the same revision twice created phantom changes")
	}
	body := []document.Block{block("A")}
	for v := int64(1); v < 4; v++ {
		body[0].Content[0].Text = strings.Repeat("A", int(v))
		f.env.Call(t, "PUT", f.path+"/content", f.session.AccessToken, writeBody(v, uuid.NewString(), "Edited", body), 200)
	}
	end := makeVersion(4)
	type history struct {
		Items                                 []struct{ Version int64 }
		Total, AfterRevision, ThroughRevision int64
		NextBefore                            *int64 `json:"next_before"`
	}
	raw := f.env.Call(t, "GET", f.path+"/versions/"+end.ID+"/revisions?from_id="+start.ID+"&page_size=2", guest.AccessToken, nil, 200)
	first := testenv.Decode[history](t, raw)
	if first.Total != 3 || len(first.Items) != 2 || first.NextBefore == nil || *first.NextBefore != 3 {
		t.Fatalf("wrong history window: %s", raw.Data)
	}
	page := testenv.Decode[history](t, f.env.Call(t, "GET", f.path+"/versions/"+end.ID+"/revisions?from_id="+start.ID+"&page_size=2&before_revision=3", guest.AccessToken, nil, 200))
	if len(page.Items) != 1 || page.Items[0].Version != 2 {
		t.Fatal("history pagination changed the boundary")
	}
}

func TestDocumentPresenceUsesSharedAnchorsAndExpires(t *testing.T) {
	f, _, blocks, _ := collaborationFixture(t)
	repo := docstore.New(f.env.DB)
	scope := document.DirectoryScope{ActorID: f.session.User.ID, WorkspaceID: f.workspaceID, DocumentID: f.documentID}
	now := f.env.Clock.Now().UnixMilli()
	session := uuid.NewString()
	blockID := blocks[0].ID
	if err := repo.TouchPresence(t.Context(), scope, session, document.PresencePosition{BlockID: &blockID, Editing: true}, now); err != nil {
		t.Fatal(err)
	}
	other := docstore.New(f.env.DB)
	items, err := other.ListPresence(t.Context(), scope, now)
	if err != nil || len(items) != 1 || items[0].BlockID == nil || !items[0].Editing || items[0].UserID != f.session.User.ID {
		t.Fatalf("presence not shared: %+v %v", items, err)
	}
	unknown := uuid.NewString()
	if err := repo.TouchPresence(t.Context(), scope, session, document.PresencePosition{BlockID: &unknown, Editing: true}, now); err != nil {
		t.Fatal(err)
	}
	items, err = other.ListPresence(t.Context(), scope, now)
	if err != nil || items[0].BlockID != nil {
		t.Fatal("private or nonexistent anchor escaped")
	}
	items, err = other.ListPresence(t.Context(), scope, now+document.PresenceLifetime.Milliseconds())
	if err != nil || len(items) != 0 {
		t.Fatal("stale presence was counted")
	}
}
