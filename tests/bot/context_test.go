//go:build integration

package bot_test

import (
	"bytes"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/google/uuid"
	"orbis.local/orbis/internal/bot"
	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/tests/testenv"
)

func noteCreator(t *testing.T, f fixture) func(string, ...string) string {
	t.Helper()
	base := "/api/v1/workspaces/" + f.workspace
	owner := f.owner.AccessToken
	cid := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", base+"/collections", owner, map[string]any{"title": "试验"}, 201)).ID
	return func(title string, texts ...string) string {
		t.Helper()
		id := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", base+"/collections/"+cid+"/documents", owner, map[string]any{"title": title}, 201)).ID
		var blocks []document.Block
		for _, text := range texts {
			blocks = append(blocks, document.Block{ID: uuid.NewString(), Type: "paragraph", Content: []document.TextRun{{Text: text}}})
		}
		f.env.Call(t, "PUT", base+"/documents/"+id+"/content", owner, map[string]any{
			"operation_id": uuid.NewString(), "expected_version": 1, "title": title, "blocks": blocks,
		}, 200)
		return id
	}
}

func TestPrepareBotTaskIsReadOnlyBoundedAndScoped(t *testing.T) {
	f := setup(t)
	owner := f.owner.AccessToken
	makeNote := noteCreator(t, f)
	first := makeNote("验收资料", "首条记录", strings.Repeat("测", 230), "第三项", "禁止出现在节选里的第四项")
	second := makeNote("评审纪要", "仅为计划")
	makeNote("非指定材料", "不应读取的文字")
	b := f.create(t, "项目助理")
	receipt := f.write(t, "POST", b+"/tasks", draft("整理本周项目", second, first), 201)
	task := b + "/tasks/" + *receipt.TaskID
	path := task + "/context?version=1"
	f.env.Call(t, "GET", task+"/context", owner, nil, 422)
	f.env.Call(t, "GET", task+"/context?version=2", owner, nil, 409)
	// Replace the live profile; the previously confirmed brief keeps its original instructions.
	edit := profile("调整后的 Bot")
	edit["expected_version"] = 1
	edit["instructions"] = "新的长期规则"
	edit["role"] = "新身份"
	f.write(t, "PUT", b, edit, 200)
	result := f.env.Call(t, "GET", path, owner, nil, 200)
	view := testenv.Decode[bot.TaskContext](t, result)
	if view.Role != "资料整理" || view.Instructions != "缺少依据就标注" || len(view.Materials) != 2 || view.Task.Status != bot.Draft || view.Task.Version != 1 {
		t.Fatalf("invalid context: %+v", view)
	}
	if view.Materials[0].Source.ID != second || view.Materials[1].Source.ID != first {
		t.Fatal("source order changed")
	}
	excerpts := view.Materials[1].Excerpts
	if len(excerpts) != 3 || excerpts[0].Text != "首条记录" || excerpts[0].Revision != 2 || !excerpts[1].Truncated || utf8.RuneCountInString(excerpts[1].Text) != bot.PreviewRunes {
		t.Fatalf("unexpected excerpt metadata: %+v", excerpts)
	}
	if bytes.Contains(result.Body, []byte("第四项")) || bytes.Contains(result.Body, []byte("不应读取")) || result.Header.Get("Cache-Control") != "private, no-store" {
		t.Fatal("read outside selected scope")
	}
	if err := f.env.DB.Exec("UPDATE documents SET is_archived=true WHERE id=?", first).Error; err != nil {
		t.Fatal(err)
	}
	after := f.env.Call(t, "GET", path, owner, nil, 200)
	if v := testenv.Decode[bot.TaskContext](t, after); v.UnavailableSources != 1 || len(v.Materials) != 1 || bytes.Contains(after.Body, []byte(first)) || bytes.Contains(after.Body, []byte("验收资料")) {
		t.Fatal("old source disclosed after archive")
	}
	f.write(t, "PATCH", task, state("cancel", 1), 200)
	f.env.Call(t, "GET", task+"/context?version=2", owner, nil, 409)
}

func TestBotMessageEditsAndReceiptIsolation(t *testing.T) {
	f := setup(t)
	owner := f.owner.AccessToken
	b := f.create(t, "个人助理")
	saved := f.write(t, "POST", b+"/tasks", draft("原安排"), 201)
	task := b + "/tasks/" + *saved.TaskID
	changes := map[string]any{"operation_id": uuid.NewString(), "expected_version": 1, "body": "修改后\n下周复核"}
	f.env.Call(t, "PUT", task+"/messages/2", owner, changes, 404)
	f.env.Call(t, "PUT", task+"/messages/0", owner, changes, 422)
	op := "/api/v1/workspaces/" + f.workspace + "/bot-operations/" + changes["operation_id"].(string)
	f.env.Call(t, "GET", op, owner, nil, 404)
	f.write(t, "PUT", task+"/messages/1", changes, 200)
	f.write(t, "PUT", task+"/messages/1", changes, 200)
	result := testenv.Decode[bot.Receipt](t, f.env.Call(t, "GET", op, owner, nil, 200))
	if result.Version != 2 || result.TaskID == nil || *result.TaskID != *saved.TaskID {
		t.Fatal("unexpected receipt")
	}
	view := testenv.Decode[bot.Brief](t, f.env.Call(t, "GET", task, owner, nil, 200))
	if len(view.Messages) != 1 || view.Messages[0].Body != "修改后\n下周复核" || view.Task.Title != "修改后" || view.Task.Version != 2 {
		t.Fatal("edit duplicated or missing")
	}
	admin := f.env.AddUser(t, "other-admin@example.test")
	now := f.env.Clock.Now().UnixMilli()
	if err := f.env.DB.Exec("INSERT INTO workspace_members (workspace_id,user_id,role,created_at_ms,updated_at_ms) VALUES (?,?,?,?,?)", f.workspace, admin.User.ID, "admin", now, now).Error; err != nil {
		t.Fatal(err)
	}
	f.env.Call(t, "GET", op, admin.AccessToken, nil, 404)
	f.env.Call(t, "GET", task+"/context?version=2", admin.AccessToken, nil, 404)
	other := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", "/api/v1/workspaces", owner, map[string]any{"name": "第二个空间"}, 201))
	f.env.Call(t, "GET", strings.Replace(op, f.workspace, other.ID, 1), owner, nil, 404)
	f.env.Call(t, "GET", strings.Replace(task, f.workspace, other.ID, 1), owner, nil, 404)
	f.env.Call(t, "GET", strings.Replace(task, f.workspace, other.ID, 1)+"/context?version=2", owner, nil, 404)
	f.write(t, "PATCH", b, state("archive", 1), 200)
	f.env.Call(t, "GET", task+"/context?version=2", owner, nil, 409)
}
