package models

import (
	"context"
	"time"

	"orbis.local/orbis/internal/platform/fault"
)

// Event contains usage metadata only. Body, prompt, API key and upstream output are never recorded.
type Event struct {
	ID, WorkspaceID, ActorID                string
	ConnectionID, ConnectionName            string
	Provider, ModelID, ModelName            string
	Kind, Source, Status                    string
	CreatedMS                               int64  `gorm:"column:created_ms"`
	DurationMS                              int64  `gorm:"column:duration_ms"`
	FirstMS                                 *int64 `gorm:"column:first_ms"`
	InputTokens, OutputTokens, CachedTokens *int64
	AudioMS                                 *int64 `gorm:"column:audio_ms"`
}

func (Event) TableName() string { return "model_usage_events" }

type Filter struct {
	From, Until                            int64
	ModelID, ActorID, Source, ConnectionID string
}

type Summary struct {
	Day            string `json:"day"`
	ActorID        string `json:"actor_id"`
	ActorName      string `json:"actor_name"`
	ConnectionID   string `json:"connection_id"`
	ConnectionName string `json:"connection_name"`
	Provider       string `json:"provider"`
	ModelID        string `json:"model_id"`
	ModelName      string `json:"model_name"`
	Kind           string `json:"kind"`
	Source         string `json:"source"`
	Calls          int64  `json:"calls"`
	Success        int64  `json:"success"`
	Cancelled      int64  `json:"cancelled"`
	DurationMS     int64  `json:"duration_ms" gorm:"column:duration_ms"`
	FirstMS        *int64 `json:"first_ms" gorm:"column:first_ms"`
	FirstCount     int64  `json:"first_count"`
	Input          *int64 `json:"input_tokens"`
	Output         *int64 `json:"output_tokens"`
	Cached         *int64 `json:"cached_tokens"`
	Missing        int64  `json:"missing"`
	AudioMS        *int64 `json:"audio_ms" gorm:"column:audio_ms"`
}

func (s *Service) Usage(ctx context.Context, a Scope, f Filter) ([]Summary, error) {
	if err := s.authorize(ctx, a, false); err != nil {
		return nil, err
	}
	if f.Until == 0 {
		f.Until = s.clock.Now().UnixMilli() + 1
	}
	if f.From == 0 {
		f.From = f.Until - (7 * 24 * time.Hour).Milliseconds()
	}
	if f.From < 0 || f.Until <= f.From || f.Until-f.From > (366*24*time.Hour).Milliseconds() || f.ModelID != "" && !validID(f.ModelID) || f.ActorID != "" && !validID(f.ActorID) || f.ConnectionID != "" && !validID(f.ConnectionID) || len(f.Source) > 80 {
		return nil, fault.Field("query", "请选择一年以内的统计区间或检查筛选条件")
	}
	return s.repo.Report(ctx, a, f)
}
