// Package models manages workspace-owned model connections and inference.
package models

import (
	"cmp"
	"context"

	"orbis.local/orbis/internal/models/catalog"
	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
)

type Scope struct{ WorkspaceID, ActorID string }

type Connection struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"-"`
	Provider    string `json:"provider"`
	Name        string `json:"name"`
	BaseURL     string `json:"base_url,omitempty"`
	Protocol    string `json:"protocol"`
	Secret      []byte `json:"-"`
	Enabled     bool   `json:"enabled"`
	Version     int64  `json:"version"`
}

func (Connection) TableName() string { return "model_connections" }

type Model struct {
	ID           string               `json:"id"`
	WorkspaceID  string               `json:"-"`
	ConnectionID string               `json:"connection_id"`
	RemoteID     string               `json:"remote_id"`
	Name         string               `json:"name"`
	Kind         string               `json:"kind"`
	Protocol     string               `json:"protocol"` // Empty inherits the connection protocol.
	Enabled      bool                 `json:"enabled"`
	Version      int64                `json:"version"`
	Baseline     catalog.Capabilities `json:"baseline" gorm:"serializer:json"`
	Overrides    catalog.Capabilities `json:"overrides" gorm:"serializer:json"`
}

type Detection struct {
	ModelID           string `json:"model_id"`
	ModelVersion      int64  `json:"-"`
	ConnectionVersion int64  `json:"-"`
	Feature           string `json:"feature"`
	Supported         bool   `json:"supported"`
	CheckedMS         int64  `json:"checked_ms" gorm:"column:checked_ms"`
}

func (Detection) TableName() string { return "model_detections" }

type Binding struct {
	WorkspaceID string `json:"-"`
	Kind        string `json:"kind"`
	ModelID     string `json:"model_id"`
}

func (Binding) TableName() string { return "model_defaults" }

type Inventory struct {
	Connections []Connection `json:"connections"`
	Models      []Model      `json:"models"`
	Defaults    []Binding    `json:"defaults"`
	Detections  []Detection  `json:"detections"`
	Configured  bool         `json:"configured"`
}

func (m Model) EffectiveProtocol(c Connection) string {
	if m.Protocol != "" {
		return m.Protocol
	}
	return c.Protocol
}

// Effective overlays only explicitly supplied fields on the last known catalog snapshot.
func (m Model) Effective() catalog.Capabilities {
	base, manual := m.Baseline, m.Overrides
	return catalog.Capabilities{
		Context: cmp.Or(manual.Context, base.Context), Output: cmp.Or(manual.Output, base.Output), Dimensions: cmp.Or(manual.Dimensions, base.Dimensions),
		Vision: cmp.Or(manual.Vision, base.Vision), Tools: cmp.Or(manual.Tools, base.Tools), JSON: cmp.Or(manual.JSON, base.JSON), Thinking: cmp.Or(manual.Thinking, base.Thinking), Stream: cmp.Or(manual.Stream, base.Stream),
	}
}

type Store interface {
	CheckStore
	Inventory(context.Context, Scope, bool) (Inventory, error)
	Connection(context.Context, Scope, string) (Connection, error)
	Resolve(context.Context, Scope, string, string) (Model, Connection, error)
	SaveConnection(context.Context, Scope, Connection) error
	SaveModels(context.Context, Scope, []Model, int64) error
	Remove(context.Context, Scope, string, string, int64) error
	SetDefault(context.Context, Scope, Binding, string) error
	Detection(context.Context, Scope, Detection) error
	Record(context.Context, Event) error
	Report(context.Context, Scope, Filter) ([]Summary, error)
}

func Conflict() error {
	return fault.New(fault.Conflict, "MODEL_VERSION", "配置已发生变化，请刷新后重试")
}

func validKind(kind string) bool {
	switch kind {
	case protocol.Chat, protocol.Embedding, protocol.Rerank, protocol.ASR:
		return true
	}
	return false
}
