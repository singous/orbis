//go:build integration

package bot_test

import (
	"bytes"
	"sync"
	"testing"

	"github.com/google/uuid"
	"orbis.local/orbis/internal/bot"
	"orbis.local/orbis/tests/testenv"
)

type fixture struct {
	env             *testenv.Environment
	owner           testenv.Session
	workspace, path string
}

func setup(t *testing.T) fixture {
	t.Helper()
	env := testenv.New(t)
	owner, wid := env.Owner(t)
	return fixture{env, owner, wid, "/api/v1/workspaces/" + wid + "/bots"}
}

func profile(name string) map[string]any {
	return map[string]any{"operation_id": uuid.NewString(), "name": name, "role": "资料整理", "instructions": "缺少依据就标注", "avatar": "tide"}
}
func (f fixture) write(t *testing.T, method, path string, input any, status int) bot.Receipt {
	t.Helper()
	return testenv.Decode[bot.Receipt](t, f.env.Call(t, method, path, f.owner.AccessToken, input, status))
}
func (f fixture) create(t *testing.T, name string) string {
	t.Helper()
	return f.path + "/" + f.write(t, "POST", f.path, profile(name), 201).BotID
}
func (f fixture) read(t *testing.T, path string) bot.Profile {
	t.Helper()
	return testenv.Decode[bot.Profile](t, f.env.Call(t, "GET", path, f.owner.AccessToken, nil, 200))
}
func state(action string, v int64) map[string]any {
	return map[string]any{"operation_id": uuid.NewString(), "expected_version": v, "action": action}
}
func draft(text string, docs ...string) map[string]any {
	if docs == nil {
		docs = []string{}
	}
	return map[string]any{"operation_id": uuid.NewString(), "body": text, "bot_version": 1, "document_ids": docs}
}

func TestPersonalBotRoster(t *testing.T) {
	f := setup(t)
	a := f.create(t, "第一位")
	b := f.create(t, "第二位")
	if !f.read(t, a).IsPrimary || f.read(t, b).IsPrimary {
		t.Fatal("first bot must be primary")
	}
	f.write(t, "PATCH", b, state("make_primary", 1), 200)
	first, second := f.read(t, a), f.read(t, b)
	if first.IsPrimary || !second.IsPrimary || first.Version != 2 || second.Version != 2 {
		t.Fatal("switch must update both profiles")
	}
	f.env.Call(t, "PATCH", a, f.owner.AccessToken, state("archive", 1), 409)
	f.write(t, "PATCH", b, state("archive", 2), 200)
	if !f.read(t, a).IsPrimary || !f.read(t, b).IsArchived {
		t.Fatal("missing promotion")
	}
	f.env.Call(t, "POST", b+"/tasks", f.owner.AccessToken, draft("blocked"), 409)
	page := testenv.Decode[struct{ Items []bot.Profile }](t, f.env.Call(t, "GET", f.path+"?archived=true", f.owner.AccessToken, nil, 200))
	if len(page.Items) != 1 || page.Items[0].Name != "第二位" {
		t.Fatal("wrong archive")
	}
	f.write(t, "PATCH", a, state("archive", 3), 200)
	f.write(t, "PATCH", b, state("restore", 3), 200)
	if !f.read(t, b).IsPrimary {
		t.Fatal("first restored bot must be primary")
	}
	f.env.Call(t, "PATCH", b, f.owner.AccessToken, state("cancel", 4), 422)
}

func TestTaskDraftKeepsInstructionsAndNeverRunsImplicitly(t *testing.T) {
	f := setup(t)
	path := f.create(t, "整理")
	tasks := path + "/tasks"
	input := draft("  下周安排  \n复核重点 ")
	got := f.write(t, "POST", tasks, input, 201)
	if retry := f.write(t, "POST", tasks, input, 201); *got.TaskID != *retry.TaskID {
		t.Fatal("replay duplicated draft")
	}
	one := tasks + "/" + *got.TaskID
	update := profile("新名字")
	update["instructions"] = "仅对新任务生效"
	update["expected_version"] = 1
	f.write(t, "PUT", path, update, 200)
	f.env.Call(t, "POST", tasks, f.owner.AccessToken, draft("stale profile"), 409)
	msg := map[string]any{"operation_id": uuid.NewString(), "expected_version": 1, "body": "先看测试结论"}
	f.write(t, "POST", one+"/messages", msg, 200)
	f.write(t, "POST", one+"/messages", msg, 200)
	msg["body"] = "different"
	if r := f.env.Call(t, "POST", one+"/messages", f.owner.AccessToken, msg, 409); r.Code != "IDEMPOTENCY_CONFLICT" {
		t.Fatal("changed replay accepted")
	}
	f.env.Call(t, "PATCH", one, f.owner.AccessToken, state("cancel", 1), 409)
	f.write(t, "PATCH", one, state("cancel", 2), 200)
	msg["operation_id"] = uuid.NewString()
	msg["expected_version"] = 3
	f.env.Call(t, "POST", one+"/messages", f.owner.AccessToken, msg, 409)
	f.write(t, "PATCH", one, state("reopen", 3), 200)
	brief := testenv.Decode[bot.Brief](t, f.env.Call(t, "GET", one, f.owner.AccessToken, nil, 200))
	if brief.Task.Status != bot.Draft || brief.Task.Version != 4 || brief.Task.Title != "下周安排" || len(brief.Messages) != 2 || brief.Messages[1].Body != "先看测试结论" || brief.Instructions != "缺少依据就标注" {
		t.Fatalf("bad task %+v", brief)
	}
	history := testenv.Decode[struct{ Items []bot.Task }](t, f.env.Call(t, "GET", tasks+"?page_size=1", f.owner.AccessToken, nil, 200))
	if len(history.Items) != 1 || history.Items[0].ID != brief.Task.ID {
		t.Fatal("draft missing in history")
	}
	other := f.create(t, "另一个")
	f.env.Call(t, "GET", other+"/tasks/"+brief.Task.ID, f.owner.AccessToken, nil, 404)
}

func TestBotPrivacyAndMembership(t *testing.T) {
	f := setup(t)
	user := f.env.AddUser(t, "bot-guest@example.test")
	f.env.Call(t, "GET", f.path, user.AccessToken, nil, 404)
	now := f.env.Clock.Now().UnixMilli()
	if err := f.env.DB.Exec("INSERT INTO workspace_members (workspace_id,user_id,role,created_at_ms,updated_at_ms) VALUES (?,?,?,?,?)", f.workspace, user.User.ID, "viewer", now, now).Error; err != nil {
		t.Fatal(err)
	}
	viewer := f
	viewer.owner = user
	path := viewer.create(t, "仅本人")
	task := viewer.write(t, "POST", path+"/tasks", draft("私密内容"), 201)
	f.env.Call(t, "GET", path, f.owner.AccessToken, nil, 404)
	f.env.Call(t, "GET", path+"/tasks/"+*task.TaskID, f.owner.AccessToken, nil, 404)
	f.env.Call(t, "PATCH", path, f.owner.AccessToken, state("archive", 1), 404)
	res := f.env.Call(t, "GET", f.path, f.owner.AccessToken, nil, 200)
	if bytes.Contains(res.Body, []byte("仅本人")) || res.Header.Get("Cache-Control") != "private, no-store" {
		t.Fatal("private roster leaked")
	}
	if err := f.env.DB.Exec("DELETE FROM workspace_members WHERE workspace_id=? AND user_id=?", f.workspace, user.User.ID).Error; err != nil {
		t.Fatal(err)
	}
	f.env.Call(t, "GET", path, user.AccessToken, nil, 404)
	f.env.Call(t, "PATCH", path, user.AccessToken, state("archive", 1), 404)
}

func TestTaskSourcesAreLiveAndAtomic(t *testing.T) {
	f := setup(t)
	base := "/api/v1/workspaces/" + f.workspace
	cid := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", base+"/collections", f.owner.AccessToken, map[string]any{"title": "项目"}, 201)).ID
	did := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", base+"/collections/"+cid+"/documents", f.owner.AccessToken, map[string]any{"title": "内部验收"}, 201)).ID
	path := f.create(t, "助手") + "/tasks"
	bad := draft("范围无效", did, uuid.NewString())
	f.env.Call(t, "POST", path, f.owner.AccessToken, bad, 404)
	f.env.Call(t, "POST", path, f.owner.AccessToken, draft("重复", did, did), 422)
	task := f.write(t, "POST", path, draft("周报", did), 201)
	one := path + "/" + *task.TaskID
	brief := func() bot.Brief {
		return testenv.Decode[bot.Brief](t, f.env.Call(t, "GET", one, f.owner.AccessToken, nil, 200))
	}
	if b := brief(); len(b.Sources) != 1 || b.Sources[0].Title != "内部验收" || b.Sources[0].Changed {
		t.Fatal("invalid source")
	}
	f.env.Call(t, "POST", base+"/documents/"+did+"/operations", f.owner.AccessToken, map[string]any{"operation_id": uuid.NewString(), "expected_version": 1, "operations": []any{map[string]any{"type": "update_metadata", "title": "正式验收"}}}, 200)
	if b := brief(); !b.Sources[0].Changed || b.Sources[0].Title != "正式验收" {
		t.Fatal("source revision/title did not follow live document")
	}
	if err := f.env.DB.Exec("UPDATE collections SET is_archived=true WHERE id=?", cid).Error; err != nil {
		t.Fatal(err)
	}
	r := f.env.Call(t, "GET", one, f.owner.AccessToken, nil, 200)
	if b := testenv.Decode[bot.Brief](t, r); b.UnavailableSources != 1 || len(b.Sources) != 0 || bytes.Contains(r.Body, []byte(did)) || bytes.Contains(r.Body, []byte("验收")) {
		t.Fatal("stale source leak")
	}
	change := map[string]any{"expected_version": 1, "operation_id": uuid.NewString(), "document_ids": nil}
	f.env.Call(t, "PUT", one+"/sources", f.owner.AccessToken, change, 422)
	change["document_ids"] = []string{}
	f.write(t, "PUT", one+"/sources", change, 200)
	if b := brief(); b.UnavailableSources != 0 || b.Task.Version != 2 {
		t.Fatal("could not clear sources")
	}
	h := testenv.Decode[struct{ Items []bot.Task }](t, f.env.Call(t, "GET", path, f.owner.AccessToken, nil, 200))
	if len(h.Items) != 1 {
		t.Fatal("partial draft escaped rollback")
	}
}

func TestBotConcurrentCreateAndReplay(t *testing.T) {
	f := setup(t)
	same := profile("重试")
	var wg sync.WaitGroup
	for i := range 8 {
		input := same
		if i%2 == 1 {
			input = profile("独立")
		}
		wg.Go(func() {
			res, err := f.env.Do("POST", f.path, f.owner.AccessToken, input)
			if err != nil || res.Status != 201 {
				t.Errorf("request: %d %v", res.Status, err)
			}
		})
	}
	wg.Wait()
	page := testenv.Decode[struct{ Items []bot.Profile }](t, f.env.Call(t, "GET", f.path, f.owner.AccessToken, nil, 200))
	if len(page.Items) != 5 || !page.Items[0].IsPrimary {
		t.Fatal("did not serialize concurrent creation")
	}
	for _, p := range page.Items[1:] {
		if p.IsPrimary {
			t.Fatal("multiple primaries")
		}
	}
}
