//go:build integration

package models_test

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	ws "orbis.local/orbis/internal/app/postgres"
	"orbis.local/orbis/internal/models"
	"orbis.local/orbis/internal/models/catalog"
	store "orbis.local/orbis/internal/models/postgres"
	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/workspace"
	"orbis.local/orbis/tests/testenv"
)

// The substitute lives above the network layer. No test credentials are sent to public addresses.
type fakeClient struct {
	endpoint    protocol.Endpoint
	invocations int
}

func (f *fakeClient) Discover(_ context.Context, e protocol.Endpoint) ([]string, error) {
	f.endpoint = e
	return []string{"synthetic"}, nil
}
func (f *fakeClient) Invoke(_ context.Context, e protocol.Endpoint, r protocol.Request) (protocol.Result, error) {
	f.endpoint = e
	f.invocations++
	out := protocol.Result{Chunk: protocol.Chunk{Text: "OK"}}
	switch protocol.Kind(e.Protocol) {
	case protocol.Chat:
		if r.OnChunk != nil {
			return out, r.OnChunk(out.Chunk)
		}
		if len(r.Tools) > 0 {
			out.Calls = []protocol.Call{{ID: "1", Name: "check", Arguments: "{}"}}
		}
	case protocol.Embedding:
		out.Vectors = [][]float64{{0.1, 0.2}}
	case protocol.Rerank:
		out.Ranks = []protocol.Rank{{Index: 0, Score: 0.75}}
	case protocol.ASR:
		if r.Audio == nil || r.Audio.Format != "wav" {
			return out, errors.New("missing file")
		}
	}
	return out, nil
}

func TestCallScopeResolutionAndAccounting(t *testing.T) {
	ctx := t.Context()
	env := testenv.New(t)
	owner, w := env.Owner(t)
	reader := env.AddUser(t, "reader@example.test")
	now := env.Clock.Now().UnixMilli()
	if err := env.DB.Exec("INSERT INTO workspace_members(workspace_id,user_id,role,created_at_ms,updated_at_ms) VALUES(?,?,'viewer',?,?)", w, reader.User.ID, now, now).Error; err != nil {
		t.Fatal(err)
	}
	repo := store.New(env.DB)
	client := &fakeClient{}
	svc, err := models.New(repo, workspace.New(ws.NewWorkspaces(env.DB), env.Clock), env.Clock, client, strings.Repeat("ab", 32), slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	admin := models.Scope{WorkspaceID: w, ActorID: owner.User.ID}
	viewer := models.Scope{WorkspaceID: w, ActorID: reader.User.ID}
	enabled := true
	cfg := models.ConnectionInput{Provider: "custom", Name: "alpha", BaseURL: "https://1.1.1.1/v1", Protocol: "chat", Key: "one", Enabled: &enabled}
	first, err := svc.SaveConnection(ctx, admin, "", cfg)
	if err != nil {
		t.Fatal(err)
	}
	cfg.Key = "two"
	cfg.Name = "beta"
	cfg.BaseURL = "https://8.8.8.8/v1"
	second, err := svc.SaveConnection(ctx, admin, "", cfg)
	if err != nil {
		t.Fatal(err)
	}
	add := func(c, kind, p string) string {
		ids, err := svc.SaveModels(ctx, admin, "", []models.ModelInput{{ConnectionID: c, RemoteID: "synthetic", Kind: kind, Protocol: p, Enabled: &enabled}})
		if err != nil {
			t.Fatal(err)
		}
		return ids[0]
	}
	llm := add(first, "llm", "")
	alt := add(second, "llm", "responses")
	embed := add(second, "embedding", "embedding")
	rank := add(second, "rerank", "rerank")
	asr := add(second, "asr", "transcription")
	if err = svc.SetDefault(ctx, admin, models.DefaultInput{Kind: "llm", ID: llm}); err != nil {
		t.Fatal(err)
	}
	target := models.Target{Scope: viewer, Source: "document"}
	q := protocol.Conversation{Messages: []protocol.Message{{Role: "user", Text: "private"}}}
	if _, err = svc.Chat(ctx, target, q, nil); err != nil || client.endpoint.Key != "one" || client.endpoint.Protocol != "chat" {
		t.Fatal("default", err)
	}
	target.ID = alt
	if _, err = svc.Chat(ctx, target, q, func(c protocol.Chunk) error { return context.Canceled }); !errors.Is(err, context.Canceled) || client.endpoint.Key != "two" || client.endpoint.Protocol != "responses" {
		t.Fatal("overridden protocol", err)
	}
	if _, err = svc.Probe(ctx, viewer, llm, "tools"); err == nil {
		t.Fatal("viewer probe")
	}
	if _, err = svc.Probe(ctx, admin, llm, "tools"); err != nil {
		t.Fatal(err)
	}
	inv, err := svc.Inventory(ctx, viewer)
	if err != nil || len(inv.Detections) != 1 {
		t.Fatalf("evidence missing %+v %v", inv.Detections, err)
	}
	cfg.Key = "rotated"
	cfg.Expected = 1
	if _, err = svc.SaveConnection(ctx, admin, second, cfg); err != nil {
		t.Fatal(err)
	}
	target.ID = embed
	if _, err = svc.Chat(ctx, target, q, nil); err == nil || client.invocations != 3 {
		t.Fatal("invalid modality reached upstream")
	}
	if _, err = svc.Embed(ctx, target, []string{"test"}, false); err != nil || client.endpoint.Key != "rotated" {
		t.Fatal(err)
	}
	target.ID = rank
	if _, err = svc.Rerank(ctx, target, "x", []string{"x"}); err != nil {
		t.Fatal(err)
	}
	target.ID = asr
	ms := int64(5180)
	if _, err = svc.Transcribe(ctx, target, protocol.Audio{Format: "wav", Content: strings.NewReader("audio"), DurationMS: &ms}); err != nil {
		t.Fatal(err)
	}
	env.Clock.Advance(time.Second)
	rows, err := svc.Usage(ctx, viewer, models.Filter{})
	if err != nil {
		t.Fatal(err)
	}
	var calls, cancelled, audio int64
	for _, r := range rows {
		calls += r.Calls
		cancelled += r.Cancelled
		if r.AudioMS != nil {
			audio += *r.AudioMS
		}
	}
	if calls != 6 || cancelled != 1 || audio != ms {
		t.Fatalf("unexpected report %+v", rows)
	}
	enabled = false
	cfg.Expected = 2
	if _, err = svc.SaveConnection(ctx, admin, second, cfg); err != nil {
		t.Fatal(err)
	}
	if _, err = svc.Transcribe(ctx, target, protocol.Audio{}); err == nil || client.invocations != 6 {
		t.Fatal("disabled connection used")
	}
	if _, err = svc.Discover(ctx, admin, second); err == nil {
		t.Fatal("discovery on disabled connection")
	}
	if _, err = svc.Transcribe(ctx, target, protocol.Audio{Content: io.LimitReader(strings.NewReader("x"), 1)}); err == nil {
		t.Fatal("disabled model used")
	}
}

func TestCatalogRefreshAndOverrides(t *testing.T) {
	env := testenv.New(t)
	owner, w := env.Owner(t)
	repo := store.New(env.DB)
	svc, err := models.New(repo, workspace.New(ws.NewWorkspaces(env.DB), env.Clock), env.Clock, &fakeClient{}, strings.Repeat("ab", 32), slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	a := models.Scope{WorkspaceID: w, ActorID: owner.User.ID}
	enabled, disabled := true, false
	id, err := svc.SaveConnection(t.Context(), a, "", models.ConnectionInput{Provider: "openai", Name: "built-in", Protocol: "chat", Enabled: &enabled, BaseURL: "https://1.1.1.1/v1", Key: "local"})
	if err != nil {
		t.Fatal(err)
	}
	in := models.ModelInput{ConnectionID: id, RemoteID: "gpt-4o", Kind: "llm", Enabled: &enabled, Overrides: catalog.Capabilities{Tools: &disabled}}
	unknown := in
	unknown.RemoteID = "old-unlisted-model"
	ids, err := svc.SaveModels(t.Context(), a, "", []models.ModelInput{in, unknown})
	if err != nil {
		t.Fatal(err)
	}
	if err = env.DB.Exec(`UPDATE models SET baseline='{"tools":false,"context_window":200}' WHERE workspace_id=?`, w).Error; err != nil {
		t.Fatal(err)
	}
	if err = repo.RefreshCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	m, _, err := repo.Resolve(t.Context(), a, ids[0], "")
	if err != nil {
		t.Fatal(err)
	}
	if *m.Effective().Tools || !*m.Baseline.Tools || *m.Effective().Context != 128000 {
		t.Fatal("bad merge or mutated baseline")
	}
	m, _, err = repo.Resolve(t.Context(), a, ids[1], "")
	if err != nil || *m.Effective().Context != 200 {
		t.Fatal("lost baseline")
	}
}

type delayedClient struct {
	fakeClient
	started chan string
	release chan struct{}
}

func (c *delayedClient) Invoke(ctx context.Context, e protocol.Endpoint, r protocol.Request) (protocol.Result, error) {
	c.started <- e.Model
	select {
	case <-ctx.Done():
		return protocol.Result{}, ctx.Err()
	case <-c.release:
		return c.fakeClient.Invoke(ctx, e, r)
	}
}
func TestPaidCheckReceipts(t *testing.T) {
	env := testenv.New(t)
	owner, w := env.Owner(t)
	repo := store.New(env.DB)
	client := &delayedClient{started: make(chan string, 4), release: make(chan struct{}, 1)}
	svc, err := models.New(repo, workspace.New(ws.NewWorkspaces(env.DB), env.Clock), env.Clock, client, strings.Repeat("ac", 32), slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	a := models.Scope{WorkspaceID: w, ActorID: owner.User.ID}
	enabled := true
	con, err := svc.SaveConnection(ctx, a, "", models.ConnectionInput{Provider: "custom", Name: "paid", BaseURL: "https://1.1.1.1/v1", Protocol: "chat", Key: "tmp", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	ids, err := svc.SaveModels(ctx, a, "", []models.ModelInput{{ConnectionID: con, RemoteID: "synthetic", Kind: "llm", Enabled: &enabled}})
	if err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/workspaces/" + w + "/model-checks/"
	for _, stop := range []bool{false, true} {
		id := uuid.NewString()
		ctx1, release := context.WithCancel(ctx)
		job, err := svc.SubmitCheck(ctx1, a, ids[0], "tools", id)
		release()
		if err != nil || job.Status != "running" {
			t.Fatal(job, err)
		}
		select {
		case <-client.started:
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
		for range 3 {
			j, err := svc.SubmitCheck(ctx, a, ids[0], "tools", id)
			if err != nil || j.ID != id || j.Status != "running" {
				t.Fatal(j, err)
			}
		}
		if _, err := svc.SubmitCheck(ctx, a, ids[0], "vision", id); err == nil {
			t.Fatal("different feature reused id")
		}
		env.Call(t, "GET", base+id, owner.AccessToken, nil, 200)
		if stop {
			response := env.Call(t, "DELETE", base+id, owner.AccessToken, nil, 200)
			if testenv.Decode[models.Check](t, response).Status != "cancelled" {
				t.Fatal("cancel failed")
			}
		} else {
			client.release <- struct{}{}
			for {
				status, err := svc.CheckStatus(ctx, a, id, false)
				if err != nil {
					t.Fatal(err)
				}
				if status.Status == "success" {
					if status.Result == nil || status.Result.Supported == nil || !*status.Result.Supported {
						t.Fatal("result not persisted")
					}
					break
				}
				if status.Status != "running" {
					t.Fatal(status)
				}
				select {
				case <-time.After(20 * time.Millisecond):
				case <-ctx.Done():
					t.Fatal(ctx.Err())
				}
			}
			env.Call(t, "GET", base+id, owner.AccessToken, nil, 200)
		}
	}
	svc.Close()
	if len(client.started) != 0 {
		t.Fatal("idempotent retry launched a second request")
	}
	var n int64
	if err := env.DB.Table("model_usage_events").Count(&n).Error; err != nil || n != 2 {
		t.Fatal(n, err)
	}
}
