package models

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
)

// Target identifies the consuming feature. Empty ID selects that kind's workspace default.
type Target struct {
	Scope
	ID     string
	Source string
	// When set, ID must still be the default in the same snapshot as the
	// selected credentials. An explicit ID must never bypass that check.
	DefaultRevision string
}

func disabled() error { return fault.New(fault.Conflict, "MODEL_DISABLED", "连接或模型已停用") }

func mismatch() error {
	return fault.New(fault.Validation, "MODEL_CAPABILITY", "模型类型或能力不符合请求要求")
}

func off(v *bool) bool { return v != nil && !*v }

func check(m Model, r protocol.Request) error {
	c := m.Effective()
	if r.MaxTokens < 0 || c.Output != nil && r.MaxTokens > *c.Output ||
		r.JSON && off(c.JSON) || r.OnChunk != nil && off(c.Stream) ||
		len(r.Tools) > 0 && off(c.Tools) || r.Thinking != nil && *r.Thinking && off(c.Thinking) {
		return mismatch()
	}
	for _, msg := range r.Messages {
		if msg.Image != "" && off(c.Vision) {
			return mismatch()
		}
	}
	return nil
}

func (s *Service) Chat(ctx context.Context, t Target, q protocol.Conversation, emit func(protocol.Chunk) error) (protocol.Result, error) {
	return s.run(ctx, t, protocol.Chat, protocol.Request{Conversation: q, OnChunk: emit})
}

func (s *Service) Embed(ctx context.Context, t Target, inputs []string, query bool) (protocol.Result, error) {
	r := protocol.Request{Inputs: inputs, QueryEmbedding: query}
	return s.run(ctx, t, protocol.Embedding, r)
}

func (s *Service) Rerank(ctx context.Context, t Target, query string, docs []string) (protocol.Result, error) {
	return s.run(ctx, t, protocol.Rerank, protocol.Request{Inputs: docs, Query: query})
}

// Transcribe accepts one complete audio file. The caller owns its reader and deadline.
func (s *Service) Transcribe(ctx context.Context, t Target, audio protocol.Audio) (protocol.Result, error) {
	return s.run(ctx, t, protocol.ASR, protocol.Request{Audio: &audio})
}

func (s *Service) run(ctx context.Context, t Target, kind string, r protocol.Request) (protocol.Result, error) {
	if err := s.authorize(ctx, t.Scope, false); err != nil {
		return protocol.Result{}, err
	}
	if !validText(t.Source, 80) || t.ID != "" && !validID(t.ID) {
		return protocol.Result{}, fault.Field("target", "请指定模型调用来源和有效的模型 ID")
	}
	id := t.ID
	if t.DefaultRevision != "" {
		id = ""
	}
	m, c, err := s.repo.Resolve(ctx, t.Scope, id, kind)
	if err != nil {
		return protocol.Result{}, err
	}
	if t.DefaultRevision != "" {
		current, err := selection(m, c)
		if err != nil {
			return protocol.Result{}, err
		}
		if kind != protocol.Chat || current.ID != t.ID || current.Revision != t.DefaultRevision {
			return protocol.Result{}, Conflict()
		}
	}
	if m.Kind != kind {
		return protocol.Result{}, mismatch()
	}
	if err = check(m, r); err != nil {
		return protocol.Result{}, err
	}
	if limit := m.Effective().Output; limit != nil && r.MaxTokens == 0 {
		r.MaxTokens = *limit
	}
	return s.invoke(ctx, t, m, c, r)
}

func (s *Service) invoke(ctx context.Context, t Target, m Model, c Connection, r protocol.Request) (protocol.Result, error) {
	if !m.Enabled || !c.Enabled {
		return protocol.Result{}, disabled()
	}
	e, err := s.endpoint(c)
	if err != nil {
		return protocol.Result{}, err
	}
	e.Protocol = m.EffectiveProtocol(c)
	e.Model = m.RemoteID
	if protocol.Kind(e.Protocol) != m.Kind {
		return protocol.Result{}, mismatch()
	}
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	default:
		return protocol.Result{}, fault.New(fault.Unavailable, "MODEL_BUSY", "模型请求繁忙，请稍后重试")
	}
	event := Event{
		ID: uuid.NewString(), WorkspaceID: t.WorkspaceID, ActorID: t.ActorID, Source: t.Source,
		ModelID: m.ID, ModelName: m.Name, Kind: m.Kind, ConnectionID: c.ID, ConnectionName: c.Name,
		Provider: c.Provider, CreatedMS: s.clock.Now().UnixMilli(), Status: "success",
	}
	started := time.Now()
	if emit := r.OnChunk; emit != nil {
		r.OnChunk = func(chunk protocol.Chunk) error {
			if event.FirstMS == nil {
				v := time.Since(started).Milliseconds()
				event.FirstMS = &v
			}
			return emit(chunk)
		}
	}
	result, err := s.client.Invoke(ctx, e, r)
	if err == nil {
		switch m.Kind {
		case protocol.Embedding:
			if len(result.Vectors) != len(r.Inputs) || len(result.Vectors) == 0 {
				err = mismatch()
			} else if expected := m.Effective().Dimensions; t.Source != "test" && expected != nil && *expected != len(result.Vectors[0]) {
				err = fault.New(fault.Conflict, "MODEL_DIMENSIONS", "返回的向量维度与配置不符，请检查模型和索引")
				result.Vectors = nil
			}
		case protocol.Rerank:
			if len(result.Ranks) == 0 {
				err = mismatch()
			}
		}
	}
	event.DurationMS = time.Since(started).Milliseconds()
	event.InputTokens, event.OutputTokens, event.CachedTokens = result.Input, result.Output, result.Cached
	event.AudioMS = result.AudioMS
	if event.AudioMS == nil && r.Audio != nil {
		event.AudioMS = r.Audio.DurationMS
	}
	if err != nil {
		event.Status = "failed"
		if errors.Is(err, context.Canceled) || errors.Is(ctx.Err(), context.Canceled) {
			event.Status = "cancelled"
		}
		code := "MODEL_EXECUTION"
		var f *fault.Error
		if errors.As(err, &f) {
			code = f.Code
		}
		s.log.WarnContext(ctx, "模型调用未完成", "event_id", event.ID, "model_id", event.ModelID, "provider", event.Provider, "protocol", e.Protocol, "status", event.Status, "reason", code)
	}
	// A client disconnect must not discard the cancellation record or trigger a second paid call.
	recordCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	if saveErr := s.repo.Record(recordCtx, event); saveErr != nil {
		s.log.ErrorContext(recordCtx, "模型用量写入失败", "event_id", event.ID, "model_id", m.ID, "error", saveErr)
	}
	return result, err
}
