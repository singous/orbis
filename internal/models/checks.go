package models

import (
	"context"
	"errors"
	"sync"
	"time"

	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
)

// Check is a bounded receipt. Same workspace, actor and operation ID can never
// launch two checks during the retention window, even on different replicas.
type Check struct {
	WorkspaceID string       `json:"-"`
	ActorID     string       `json:"-"`
	ID          string       `json:"id"`
	ModelID     string       `json:"model_id"`
	Feature     string       `json:"feature"`
	CreatedMS   int64        `json:"-" gorm:"column:created_ms"`
	Status      string       `json:"status"`
	Message     string       `json:"message"`
	Result      *ProbeResult `json:"result,omitempty" gorm:"serializer:json"`
}

func (Check) TableName() string { return "model_checks" }

type CheckStore interface {
	StartCheck(context.Context, Scope, Check) (Check, bool, error)
	GetCheck(context.Context, Scope, string) (Check, error)
	FinishCheck(context.Context, Scope, Check) error
}

type checkID struct {
	Scope
	ID string
}

type checks struct {
	mu      sync.Mutex
	wg      sync.WaitGroup
	closed  bool
	pending int
	active  map[checkID]context.CancelFunc
}

const checkLimit = 2 * time.Minute

// Close cancels in-flight checks and lets them flush their terminal state before closing the pool.
func (s *Service) Close() {
	s.checks.mu.Lock()
	s.checks.closed = true
	for _, cancel := range s.checks.active {
		cancel()
	}
	s.checks.mu.Unlock()
	s.checks.wg.Wait()
}

func (s *Service) SubmitCheck(ctx context.Context, a Scope, modelID, feature, operation string) (Check, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return Check{}, err
	}
	m, c, err := s.repo.Resolve(ctx, a, modelID, "")
	if err != nil {
		return Check{}, err
	}
	if !m.Enabled || !c.Enabled {
		return Check{}, disabled()
	}
	if !validID(operation) {
		return Check{}, fault.Field("operation_id", "需要操作 ID")
	}
	switch feature {
	case "", "tools", "stream", "vision", "structured_output", "thinking":
	default:
		return Check{}, fault.Field("feature", "无效的能力")
	}
	if feature != "" && m.Kind != protocol.Chat {
		return Check{}, mismatch()
	}
	if s.vault == nil {
		return Check{}, missingKey()
	}
	job := Check{WorkspaceID: a.WorkspaceID, ActorID: a.ActorID, ID: operation, ModelID: m.ID, Feature: feature, CreatedMS: s.clock.Now().UnixMilli(), Status: "running"}
	s.checks.mu.Lock()
	if s.checks.closed || s.checks.pending >= cap(s.slots) {
		s.checks.mu.Unlock()
		return Check{}, fault.New(fault.Unavailable, "MODEL_BUSY", "请稍后重试")
	}
	s.checks.wg.Add(1)
	s.checks.pending++
	s.checks.mu.Unlock()
	saved, created, err := s.repo.StartCheck(ctx, a, job)
	if err != nil || !created {
		s.checks.mu.Lock()
		s.checks.pending--
		s.checks.mu.Unlock()
		s.checks.wg.Done()
		return saved, err
	}
	run, cancel := context.WithTimeout(context.Background(), checkLimit)
	key := checkID{a, operation}
	s.checks.mu.Lock()
	if s.checks.closed {
		cancel()
	}
	s.checks.active[key] = cancel
	s.checks.mu.Unlock()
	go func() {
		defer s.checks.wg.Done()
		defer func() {
			cancel()
			s.checks.mu.Lock()
			s.checks.pending--
			delete(s.checks.active, key)
			s.checks.mu.Unlock()
		}()
		s.executeCheck(run, cancel, a, m, c, job)
	}()
	return saved, nil
}

func (s *Service) executeCheck(ctx context.Context, cancel context.CancelFunc, a Scope, m Model, c Connection, job Check) {
	// Cancellation can arrive at another API replica. Never retry an interrupted paid request.
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		tick := time.NewTicker(time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				current, err := s.repo.GetCheck(ctx, a, job.ID)
				if err != nil || current.Status != "running" {
					cancel()
					return
				}
			}
		}
	}()
	result, err := s.checkedProbe(ctx, a, m, c, job)
	if ctx.Err() != nil {
		err = ctx.Err()
	}
	cancel()
	<-stopped
	job.Status = "success"
	job.Result = &result
	if err != nil {
		job.Status = "failed"
		job.Result = nil
		job.Message = "模型请求未完成"
		var f *fault.Error
		switch {
		case errors.Is(err, context.Canceled):
			job.Status = "cancelled"
			job.Message = "请求已取消"
		case errors.Is(err, context.DeadlineExceeded):
			job.Message = "模型请求超时"
		case errors.As(err, &f):
			job.Message = f.Message
		}
	}
	finish, stop := context.WithTimeout(context.Background(), 3*time.Second)
	defer stop()
	if err := s.repo.FinishCheck(finish, a, job); err != nil {
		s.log.Error("模型测试结果写入失败", "check_id", job.ID, "error", err)
	}
}

func (s *Service) CheckStatus(ctx context.Context, a Scope, id string, stop bool) (Check, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return Check{}, err
	}
	job, err := s.repo.GetCheck(ctx, a, id)
	if err != nil || job.Status != "running" {
		return job, err
	}
	if stop || s.clock.Now().UnixMilli() > job.CreatedMS+(checkLimit+10*time.Second).Milliseconds() {
		job.Status = "cancelled"
		job.Message = "请求已取消"
		if !stop {
			job.Status = "failed"
			job.Message = "模型测试已过期，请检查用量后再试"
		}
		if err := s.repo.FinishCheck(ctx, a, job); err != nil {
			return Check{}, err
		}
		s.checks.mu.Lock()
		if cancel := s.checks.active[checkID{a, id}]; cancel != nil {
			cancel()
		}
		s.checks.mu.Unlock()
		return s.repo.GetCheck(ctx, a, id)
	}
	return job, nil
}

// A concurrent key rotation or permission change must not redirect a paid test.
func (s *Service) checkedProbe(ctx context.Context, a Scope, m Model, c Connection, job Check) (ProbeResult, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return ProbeResult{}, err
	}
	current, conn, err := s.repo.Resolve(ctx, a, m.ID, "")
	if err != nil {
		return ProbeResult{}, err
	}
	if current.Version != m.Version || conn.Version != c.Version {
		return ProbeResult{}, Conflict()
	}
	receipt, err := s.repo.GetCheck(ctx, a, job.ID)
	if err != nil {
		return ProbeResult{}, err
	}
	if receipt.Status != "running" {
		return ProbeResult{}, context.Canceled
	}
	return s.probe(ctx, a, current, conn, job.Feature)
}
