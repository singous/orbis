//go:build integration

package models_test

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/models"
	store "orbis.local/orbis/internal/models/postgres"
	"orbis.local/orbis/tests/testenv"
)

type data = map[string]any

func TestWorkspaceModelLifecycle(t *testing.T) {
	e := testenv.New(t)
	owner, w := e.Owner(t)
	token := owner.AccessToken
	member := e.AddUser(t, "reader@example.test")
	root := "/api/v1/workspaces/" + w
	now := e.Clock.Now().UnixMilli()
	if err := e.DB.Exec("INSERT INTO workspace_members(workspace_id,user_id,role,created_at_ms,updated_at_ms) VALUES(?,?,'viewer',?,?)", w, member.User.ID, now, now).Error; err != nil {
		t.Fatal(err)
	}
	e.Call(t, "GET", root+"/model-providers", token, nil, 200)
	get := func(tok string) models.Inventory {
		return testenv.Decode[models.Inventory](t, e.Call(t, "GET", root+"/models", tok, nil, 200))
	}
	if !get(token).Configured {
		t.Fatal("test key missing")
	}
	cfg := data{"provider": "custom", "base_url": "https://127.0.0.1/v1", "api_key": "synthetic-key", "name": "first", "protocol": "chat", "enabled": true}
	e.Call(t, "POST", root+"/model-connections", member.AccessToken, cfg, 403)
	e.Call(t, "POST", root+"/model-connections", token, cfg, 422)
	cfg["base_url"] = "https://1.1.1.1/v1" // An address literal for validation only. No outbound call.
	con := testenv.Decode[struct{ ID string }](t, e.Call(t, "POST", root+"/model-connections", token, cfg, 200)).ID
	e.Call(t, "POST", root+"/model-connections", token, cfg, 409)
	var secret []byte
	if err := e.DB.Raw("select secret from model_connections where id=?", con).Row().Scan(&secret); err != nil || len(secret) == 0 || bytes.Contains(secret, []byte("synthetic-key")) {
		t.Fatal("unencrypted credential", err)
	}
	for _, tok := range []string{member.AccessToken, token} {
		r := e.Call(t, "GET", root+"/models", tok, nil, 200)
		if strings.Contains(string(r.Body), "synthetic-key") || strings.Contains(string(r.Body), "secret") || tok != token && bytes.Contains(r.Body, []byte("1.1.1.1")) {
			t.Fatal("unsafe projection")
		}
	}
	delete(cfg, "api_key")
	cfg["expected_version"] = 1
	cfg["name"] = "edited"
	path := root + "/model-connections/" + con
	e.Call(t, "PUT", path, token, cfg, 200)
	e.Call(t, "PUT", path, token, cfg, 409)
	cfg["expected_version"] = 2
	cfg["base_url"] = "https://8.8.8.8/v1"
	e.Call(t, "PUT", path, token, cfg, 422)
	cfg["api_key"] = "replacement"
	e.Call(t, "PUT", path, token, cfg, 200)
	item := data{"connection_id": con, "name": "fast", "kind": "llm", "remote_id": "gpt-4o", "enabled": true, "protocol": "", "overrides": data{"tools": false}}
	e.Call(t, "POST", root+"/models/batch", token, data{"items": []data{item, item}}, 409)
	if len(get(token).Models) != 0 {
		t.Fatal("partial batch")
	}
	mid := testenv.Decode[struct{ IDs []string }](t, e.Call(t, "POST", root+"/models", token, item, 200)).IDs[0]
	m := get(member.AccessToken).Models[0]
	if m.Baseline.Tools != nil || m.Overrides.Tools == nil || *m.Overrides.Tools {
		t.Fatal("custom model inherited or lost explicit false")
	}
	modelPath := root + "/models/" + mid
	item["expected_version"] = 1
	item["overrides"] = data{}
	e.Call(t, "PUT", modelPath, token, item, 200)
	e.Call(t, "PUT", modelPath, token, item, 409)
	if get(token).Models[0].Overrides.Tools != nil {
		t.Fatal("override not cleared")
	}
	b := data{"kind": "llm", "model_id": mid, "previous_id": ""}
	e.Call(t, "PUT", root+"/model-defaults", member.AccessToken, b, 403)
	e.Call(t, "PUT", root+"/model-defaults", token, b, 200)
	e.Call(t, "PUT", root+"/model-defaults", token, b, 409)
	e.Call(t, "DELETE", modelPath+"?expected_version=2", token, nil, 409)
	e.Call(t, "DELETE", path+"?expected_version=3", token, nil, 409)
	other := testenv.Decode[struct{ ID string }](t, e.Call(t, "POST", "/api/v1/workspaces", token, data{"name": "other"}, 201)).ID
	e.Call(t, "POST", "/api/v1/workspaces/"+other+"/models/"+mid+"/test", token, nil, 404)
	e.Call(t, "POST", modelPath+"/test", member.AccessToken, nil, 403)
	e.Call(t, "PUT", root+"/model-defaults", token, data{"kind": "llm", "model_id": "", "previous_id": mid}, 200)
	item["expected_version"] = 2
	item["enabled"] = false
	e.Call(t, "PUT", modelPath, token, item, 200)
	if len(get(member.AccessToken).Models) != 0 {
		t.Fatal("disabled model exposed")
	}
	e.Call(t, "POST", modelPath+"/test", token, nil, 409)
	e.Call(t, "DELETE", modelPath+"?expected_version=3", token, nil, 200)
	e.Call(t, "DELETE", path+"?expected_version=3", token, nil, 200)
	if len(get(token).Connections) != 0 {
		t.Fatal("delete failed")
	}
	repo := store.New(e.DB)
	zero := int64(0)
	event := models.Event{ID: uuid.NewString(), WorkspaceID: w, ActorID: owner.User.ID, ConnectionID: con, ConnectionName: "first", ModelID: mid, ModelName: "fast", Kind: "llm", Provider: "custom", Source: "test", CreatedMS: now, Status: "success", InputTokens: &zero}
	if err := repo.Record(t.Context(), event); err != nil {
		t.Fatal(err)
	}
	event.ID = uuid.NewString()
	event.InputTokens = nil
	event.Status = "cancelled"
	if err := repo.Record(t.Context(), event); err != nil {
		t.Fatal(err)
	}
	e.Clock.Advance(time.Second)
	report := testenv.Decode[struct{ Items []models.Summary }](t, e.Call(t, "GET", root+"/model-usage?actor_id="+owner.User.ID, member.AccessToken, nil, 200))
	if len(report.Items) != 1 || report.Items[0].Missing != 1 || report.Items[0].Input == nil || *report.Items[0].Input != 0 || report.Items[0].Output != nil || report.Items[0].Cancelled != 1 {
		t.Fatalf("usage: %+v", report)
	}
	if err := e.DB.Exec("DELETE FROM workspace_members WHERE workspace_id=? AND user_id=?", w, member.User.ID).Error; err != nil {
		t.Fatal(err)
	}
	e.Call(t, "GET", root+"/model-usage", member.AccessToken, nil, 404)
}

func TestAsyncCheckDoesNotExposeKeyFailureOrRepeatWork(t *testing.T) {
	env := testenv.New(t)
	owner, w := env.Owner(t)
	token := owner.AccessToken
	base := "/api/v1/workspaces/" + w
	connection := testenv.Decode[struct{ ID string }](t, env.Call(t, "POST", base+"/model-connections", token, data{
		"provider": "custom", "name": "demo", "protocol": "chat", "base_url": "https://1.1.1.1/v1", "api_key": "never-forward-this", "enabled": true,
	}, 200))
	model := testenv.Decode[struct{ IDs []string }](t, env.Call(t, "POST", base+"/models", token, data{
		"connection_id": connection.ID, "remote_id": "assistant", "kind": "llm", "enabled": true,
	}, 200))
	// Force a local decryption failure before dialing. Never transmit a test credential.
	if err := env.DB.Exec("UPDATE model_connections SET secret='invalid'::bytea WHERE id=?", connection.ID).Error; err != nil {
		t.Fatal(err)
	}
	op := uuid.NewString()
	path := base + "/models/" + model.IDs[0]
	env.Call(t, "POST", path+"/test", token, data{"operation_id": op}, 202)
	status := base + "/model-checks/" + op
	for range 100 {
		result := env.Call(t, "GET", status, token, nil, 200)
		job := testenv.Decode[models.Check](t, result)
		if bytes.Contains(result.Body, []byte("never-forward-this")) {
			t.Fatal("secret disclosed")
		}
		if job.Status == "failed" {
			retry := testenv.Decode[models.Check](t, env.Call(t, "POST", path+"/test", token, data{"operation_id": op}, 202))
			if retry.ID != op || retry.Status != "failed" || retry.Message == "" {
				t.Fatal("lost receipt")
			}
			env.Call(t, "POST", path+"/detect", token, data{"operation_id": op, "feature": "tools"}, 409)
			env.Call(t, "DELETE", status, token, nil, 200)
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("timed out waiting for local failure")
}

func TestConcurrentModelEdits(t *testing.T) {
	env := testenv.New(t)
	owner, w := env.Owner(t)
	root := "/api/v1/workspaces/" + w + "/model-connections"
	create := data{"provider": "custom", "base_url": "https://1.1.1.1/v1", "api_key": "test-only", "name": "demo", "protocol": "chat", "enabled": true}
	id := testenv.Decode[struct{ ID string }](t, env.Call(t, "POST", root, owner.AccessToken, create, 200)).ID
	statuses := make(chan int, 2)
	for _, name := range []string{"first", "second"} {
		go func() {
			r, err := env.Do("PUT", root+"/"+id, owner.AccessToken, data{"provider": "custom", "base_url": "https://1.1.1.1/v1", "name": name, "protocol": "chat", "enabled": true, "expected_version": 1})
			if err != nil {
				t.Error(err)
			}
			statuses <- r.Status
		}()
	}
	a, b := <-statuses, <-statuses
	if !(a == 200 && b == 409 || a == 409 && b == 200) {
		t.Fatalf("expected one write and one conflict, got %d and %d", a, b)
	}
}
