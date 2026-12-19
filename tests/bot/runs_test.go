//go:build integration

package bot_test

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	appstore "orbis.local/orbis/internal/app/postgres"
	"orbis.local/orbis/internal/bot"
	botstore "orbis.local/orbis/internal/bot/postgres"
	"orbis.local/orbis/internal/workspace"
	"orbis.local/orbis/tests/testenv"
)

// This double isolates queue behavior. The model-service integration tests
// replace only the provider client, in models_test.go.
type testGenerator struct {
	target bot.Target
	calls  atomic.Int32
	answer func(context.Context, bot.Job, bot.TaskContext) (string, error)
}

func (g *testGenerator) Target(context.Context, bot.Scope) (*bot.Target, error) {
	return &g.target, nil
}
func (g *testGenerator) Reply(ctx context.Context, j bot.Job, in bot.TaskContext) (string, error) {
	g.calls.Add(1)
	return g.answer(ctx, j, in)
}

type runSetup struct {
	fixture
	runtime  *bot.Service
	provider *testGenerator
	store    *botstore.Repository
	scope    bot.Scope
	request  bot.Change
	task     string
}

func prepareRun(t *testing.T, f fixture, ids ...string) runSetup {
	t.Helper()
	store := botstore.New(f.env.DB)
	provider := &testGenerator{target: bot.Target{ID: uuid.NewString(), Name: "Test only", Revision: "test-a"}}
	service := bot.New(store, workspace.New(appstore.NewWorkspaces(f.env.DB), f.env.Clock), f.env.Clock, provider)
	path := f.create(t, "任务测试") + "/tasks"
	item := f.write(t, "POST", path, draft("整理记录", ids...), 201)
	sc := bot.Scope{WorkspaceID: f.workspace, ActorID: f.owner.User.ID}
	input := bot.Change{BotID: item.BotID, TaskID: *item.TaskID, OperationID: uuid.NewString(), ExpectedVersion: 1, Action: bot.QueueReply, ModelID: provider.target.ID, ModelRevision: provider.target.Revision}
	return runSetup{fixture: f, runtime: service, provider: provider, store: store, scope: sc, request: input, task: path + "/" + *item.TaskID}
}
func (r runSetup) queue(t *testing.T) {
	t.Helper()
	receipt, err := r.runtime.Apply(t.Context(), r.scope, r.request)
	if err != nil || receipt.Version != r.request.ExpectedVersion+1 {
		t.Fatalf("queue: %+v %v", receipt, err)
	}
}
func (r runSetup) get(t *testing.T) bot.Brief {
	t.Helper()
	return testenv.Decode[bot.Brief](t, r.env.Call(t, "GET", r.task, r.owner.AccessToken, nil, 200))
}

func TestNoModelCannotQueueAndDoesNotAutoStart(t *testing.T) {
	r := prepareRun(t, setup(t))
	if ok, err := r.runtime.ProcessNext(t.Context()); ok || err != nil {
		t.Fatalf("draft was queued: %v", err)
	}
	ctx := testenv.Decode[bot.TaskContext](t, r.env.Call(t, "GET", r.task+"/context?version=1", r.owner.AccessToken, nil, 200))
	if ctx.Target != nil {
		t.Fatal("test provider leaked into production")
	}
	input := map[string]any{"expected_version": 1, "operation_id": r.request.OperationID, "model_id": r.provider.target.ID, "model_revision": r.provider.target.Revision}
	if v := r.env.Call(t, "POST", r.task+"/runs", r.owner.AccessToken, input, 503); v.Code != "BOT_MODEL_UNAVAILABLE" {
		t.Fatal(v.Code)
	}
	if b := r.get(t); b.Task.Version != 1 || len(b.Runs) != 0 || r.provider.calls.Load() != 0 {
		t.Fatal("unavailable model changed task")
	}
	input["api_key"] = "not-allowed"
	r.env.Call(t, "POST", r.task+"/runs", r.owner.AccessToken, input, 400)
}

func TestBotQueueDeduplicatesAndOnlyOneWorkerClaims(t *testing.T) {
	r := prepareRun(t, setup(t))
	r.provider.answer = func(_ context.Context, j bot.Job, in bot.TaskContext) (string, error) {
		if len(in.Messages) != 1 || in.Messages[0].Body != "整理记录" || j.Scope != r.scope || in.Task.Version != 2 || in.Role != "资料整理" || j.ModelID != r.provider.target.ID {
			return "", errors.New("bad context")
		}
		return "测试回复", nil
	}
	r.queue(t)
	r.queue(t)
	if b := r.get(t); len(b.Runs) != 1 || b.Runs[0].Status != bot.Queued {
		t.Fatal("bad queued result")
	}
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if _, err := r.runtime.ProcessNext(t.Context()); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	r.queue(t)
	view := r.get(t)
	if len(view.Runs) != 1 || view.Runs[0].Status != bot.Succeeded || view.Runs[0].Reply != "测试回复" || r.provider.calls.Load() != 1 {
		t.Fatalf("duplicated or missing result: %+v", view)
	}
}

func TestBotCancellationDiscardsLateReply(t *testing.T) {
	r := prepareRun(t, setup(t))
	started := make(chan struct{})
	r.provider.answer = func(ctx context.Context, _ bot.Job, _ bot.TaskContext) (string, error) {
		close(started)
		<-ctx.Done()
		return "不能展示的迟到结果", nil
	}
	r.queue(t)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { _, err := r.runtime.ProcessNext(ctx); done <- err }()
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("worker did not start")
	}
	r.env.Call(t, "POST", r.task+"/messages", r.owner.AccessToken, map[string]any{"operation_id": uuid.NewString(), "expected_version": 2, "body": "不能修改"}, 409)
	r.write(t, "PATCH", r.task, state("cancel", 2), 200)
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("worker did not observe cancellation: %v", err)
		}
	case <-ctx.Done():
		t.Fatal("upstream request not cancelled")
	}
	if v := r.get(t); v.Task.Status != bot.Cancelled || v.Runs[0].Status != bot.Cancelled || v.Runs[0].Reply != "" {
		t.Fatalf("late write: %+v", v)
	}
}

func TestBotAbandonedClaimIsNotReplayed(t *testing.T) {
	r := prepareRun(t, setup(t))
	r.queue(t)
	claimed, err := r.store.Claim(t.Context(), r.env.Clock.Now().UnixMilli())
	if err != nil || claimed == nil {
		t.Fatal(err)
	}
	r.env.Clock.Advance(bot.RunTimeout + time.Second)
	if ok, err := r.runtime.ProcessNext(t.Context()); err != nil || ok {
		t.Fatalf("model request replayed: %v", err)
	}
	if err := r.store.Finish(t.Context(), *claimed, r.env.Clock.Now().UnixMilli(), "stale reply", ""); err != nil {
		t.Fatal(err)
	}
	view := r.get(t)
	if view.Runs[0].Status != bot.Failed || view.Runs[0].Reply != "" || view.Runs[0].Failure != "interrupted" || r.provider.calls.Load() != 0 {
		t.Fatal("expired job was replayed")
	}
}

func TestModelChangeStopsBeforeSending(t *testing.T) {
	r := prepareRun(t, setup(t))
	r.queue(t)
	r.provider.target.Revision = "test-b"
	if _, err := r.runtime.ProcessNext(t.Context()); err != nil {
		t.Fatal(err)
	}
	if v := r.get(t); v.Runs[0].Failure != "model_changed" || r.provider.calls.Load() != 0 {
		t.Fatal("silently switched models")
	}
}

func TestSourceVisibilityAlsoGovernsReplies(t *testing.T) {
	f := setup(t)
	base := "/api/v1/workspaces/" + f.workspace
	cid := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", base+"/collections", f.owner.AccessToken, map[string]any{"title": "核验"}, 201)).ID
	id := testenv.Decode[struct{ ID string }](t, f.env.Call(t, "POST", base+"/collections/"+cid+"/documents", f.owner.AccessToken, map[string]any{"title": "材料"}, 201)).ID
	r := prepareRun(t, f, id)
	r.provider.answer = func(_ context.Context, _ bot.Job, ctx bot.TaskContext) (string, error) {
		if len(ctx.Materials) != 1 || ctx.Materials[0].Source.ID != id {
			return "", errors.New("wrong source")
		}
		return "仅限原授权", nil
	}
	r.queue(t)
	if _, err := r.runtime.ProcessNext(t.Context()); err != nil {
		t.Fatal(err)
	}
	if r.get(t).Runs[0].Reply != "仅限原授权" {
		t.Fatal("missing reply")
	}
	if err := f.env.DB.Exec("UPDATE documents SET is_archived=true WHERE id=?", id).Error; err != nil {
		t.Fatal(err)
	}
	if output := r.get(t).Runs[0]; !output.Hidden || output.Reply != "" {
		t.Fatal("archived document's reply still visible")
	}
	r.request.ExpectedVersion = 2
	r.request.OperationID = uuid.NewString()
	if _, err := r.runtime.Apply(t.Context(), r.scope, r.request); err == nil {
		t.Fatal("accepted inaccessible source")
	}
}

func TestBotFailureIsRecordedWithoutPublishingPartialOutput(t *testing.T) {
	r := prepareRun(t, setup(t))
	upstream := errors.New("synthetic upstream failure")
	r.provider.answer = func(context.Context, bot.Job, bot.TaskContext) (string, error) { return "partial body", upstream }
	r.queue(t)
	if _, err := r.runtime.ProcessNext(t.Context()); !errors.Is(err, upstream) {
		t.Fatalf("missing original error %v", err)
	}
	result := r.get(t).Runs[0]
	if result.Failure != "generation_failed" || result.Reply != "" || result.Status != bot.Failed {
		t.Fatalf("partial output leaked: %+v", result)
	}
	if processed, err := r.runtime.ProcessNext(t.Context()); processed || err != nil {
		t.Fatalf("unexpected automatic retry: %v", err)
	}
}

func TestQueuedBotIsStoppableWithoutCallingModel(t *testing.T) {
	r := prepareRun(t, setup(t))
	r.queue(t)
	r.write(t, "PATCH", r.path+"/"+r.request.BotID, state("archive", 1), 200)
	if processed, err := r.runtime.ProcessNext(t.Context()); processed || err != nil {
		t.Fatal("archived task executed")
	}
	if b := r.get(t); b.Runs[0].Status != bot.Cancelled || r.provider.calls.Load() != 0 {
		t.Fatal("archiving left an active job")
	}
}

func TestBotRejectsStaleTargetWithoutCreatingRuns(t *testing.T) {
	r := prepareRun(t, setup(t))
	r.provider.target.Revision = "updated"
	if _, err := r.runtime.Apply(t.Context(), r.scope, r.request); err == nil {
		t.Fatal("accepted outdated deployment")
	}
	if b := r.get(t); b.Task.Version != 1 || len(b.Runs) > 0 {
		t.Fatal("stale target consumed version")
	}
}

func TestWorkerStopsAndJoinsTheRunningRequest(t *testing.T) {
	r := prepareRun(t, setup(t))
	started := make(chan struct{})
	r.provider.answer = func(ctx context.Context, _ bot.Job, _ bot.TaskContext) (string, error) {
		close(started)
		<-ctx.Done()
		return "", ctx.Err()
	}
	r.queue(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); r.runtime.Serve(ctx, slog.New(slog.DiscardHandler)) }()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("worker did not claim the task")
	}
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("worker did not join in-flight call")
	}
	if b := r.get(t); b.Runs[0].Failure != "interrupted" || b.Runs[0].Reply != "" {
		t.Fatal("interrupted request was left active")
	}
}

func TestTaskListTracksOnlyTheCurrentRunWithoutItsContent(t *testing.T) {
	r := prepareRun(t, setup(t))
	assertList := func(want string) {
		t.Helper()
		res := r.env.Call(t, "GET", r.path+"/"+r.request.BotID+"/tasks", r.owner.AccessToken, nil, 200)
		page := testenv.Decode[struct{ Items []bot.Task }](t, res)
		if len(page.Items) != 1 || page.Items[0].RunStatus != want {
			t.Fatalf("task list should show %q, got %+v", want, page.Items)
		}
		for _, private := range []string{"仅详情显示", r.provider.target.Name, "缺少依据就标注", "model_id", "reply"} {
			if bytes.Contains(res.Body, []byte(private)) {
				t.Fatal("list included private run data")
			}
		}
	}
	assertList("")
	r.queue(t)
	assertList(bot.Queued)
	job, err := r.store.Claim(t.Context(), r.env.Clock.Now().UnixMilli())
	if err != nil || job == nil {
		t.Fatalf("claim: %v", err)
	}
	assertList(bot.Running)
	if err := r.store.Finish(t.Context(), *job, r.env.Clock.Now().UnixMilli(), "仅详情显示", ""); err != nil {
		t.Fatal(err)
	}
	assertList(bot.Succeeded)
	r.write(t, "POST", r.task+"/messages", map[string]any{
		"operation_id": uuid.NewString(), "body": "请补充依据", "expected_version": 2,
	}, 200)
	assertList("")
}
