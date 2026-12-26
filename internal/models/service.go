package models

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"errors"
	"log/slog"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/models/catalog"
	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/clock"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

type Service struct {
	repo   Store
	ws     *workspace.Service
	clock  clock.Clock
	vault  cipher.AEAD
	client protocol.Client
	log    *slog.Logger
	slots  chan struct{}
	checks checks
}

func New(store Store, ws *workspace.Service, wall clock.Clock, client protocol.Client, key string, logger *slog.Logger) (*Service, error) {
	s := &Service{repo: store, ws: ws, clock: wall, client: client, log: logger, slots: make(chan struct{}, 32)}
	s.checks.active = make(map[checkID]context.CancelFunc)
	if key != "" {
		raw, err := hex.DecodeString(key)
		if err != nil || len(raw) != 32 {
			return nil, errors.New("ORBIS_MODEL_KEY must be 32 hex-encoded bytes")
		}
		block, err := aes.NewCipher(raw)
		if err != nil {
			return nil, err
		}
		if s.vault, err = cipher.NewGCMWithRandomNonce(block); err != nil {
			return nil, err
		}
	}
	return s, nil
}

func (s *Service) authorize(ctx context.Context, a Scope, manage bool) error {
	p := workspace.Read
	if manage {
		p = workspace.ManageModels
	}
	// A grant to a single document never conveys access to workspace credentials.
	return s.ws.Require(workspace.WithDocumentAccess(ctx, "", ""), a.ActorID, a.WorkspaceID, p)
}

func (s *Service) Inventory(ctx context.Context, a Scope) (Inventory, error) {
	if err := s.authorize(ctx, a, false); err != nil {
		return Inventory{}, err
	}
	err := s.authorize(ctx, a, true)
	var f *fault.Error
	if err != nil && (!errors.As(err, &f) || f.Kind != fault.Forbidden) {
		return Inventory{}, err
	}
	inv, err := s.repo.Inventory(ctx, a, err == nil)
	inv.Configured = s.vault != nil
	return inv, err
}

func validText(v string, n int) bool {
	return v != "" && len(v) <= n && strings.IndexFunc(v, unicode.IsControl) < 0
}

func validID(id string) bool {
	v, err := uuid.Parse(id)
	return err == nil && v != uuid.Nil && v.String() == id
}

func missingKey() error {
	return fault.New(fault.Unavailable, "MODEL_KEY_MISSING", "请先在服务端配置 ORBIS_MODEL_KEY")
}

func aad(c Connection) []byte { return []byte(c.WorkspaceID + "|" + c.ID + "|" + c.BaseURL) }

func (s *Service) endpoint(c Connection) (protocol.Endpoint, error) {
	if s.vault == nil {
		return protocol.Endpoint{}, missingKey()
	}
	key, err := s.vault.Open(nil, nil, c.Secret, aad(c))
	if err != nil {
		return protocol.Endpoint{}, fault.New(fault.Unavailable, "MODEL_KEY_INVALID", "无法读取连接密钥，请检查服务端密钥或重新设置 API Key")
	}
	return protocol.Endpoint{BaseURL: c.BaseURL, Protocol: c.Protocol, Provider: c.Provider, Key: string(key)}, nil
}

type ConnectionInput struct {
	Name     string `json:"name"`
	Provider string `json:"provider"`
	BaseURL  string `json:"base_url"`
	Key      string `json:"api_key"`
	Protocol string `json:"protocol"`
	Enabled  *bool  `json:"enabled"`
	Expected int64  `json:"expected_version"`
}

func (s *Service) SaveConnection(ctx context.Context, a Scope, id string, in ConnectionInput) (string, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return "", err
	}
	if s.vault == nil {
		return "", missingKey()
	}
	in.Name = strings.TrimSpace(in.Name)
	in.BaseURL = strings.TrimRight(strings.TrimSpace(in.BaseURL), "/")
	in.Key = strings.TrimSpace(in.Key)
	if !validText(in.Name, 160) || !catalog.Known(in.Provider) || protocol.Kind(in.Protocol) == "" || in.Enabled == nil {
		return "", fault.Field("connection", "请检查连接名称、供应商、协议和启用状态")
	}
	if id == "" && in.Expected != 0 || id != "" && in.Expected <= 0 {
		return "", fault.Field("expected_version", "版本号无效")
	}
	var c Connection
	if id != "" {
		old, err := s.repo.Connection(ctx, a, id)
		if err != nil {
			return "", err
		}
		if old.Version != in.Expected {
			return "", Conflict()
		}
		if old.Provider != in.Provider {
			return "", fault.Field("provider", "不能修改供应商")
		}
		if old.BaseURL != in.BaseURL && in.Key == "" {
			return "", fault.New(fault.Validation, "MODEL_REKEY", "更换地址时请重新填写 API Key")
		}
		c = old
	} else {
		c = Connection{ID: uuid.NewString(), WorkspaceID: a.WorkspaceID, Provider: in.Provider}
	}
	if c.BaseURL != in.BaseURL || *in.Enabled && !c.Enabled {
		timeout, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		if err := protocol.ValidateURL(timeout, in.BaseURL); err != nil {
			return "", err
		}
	}
	c.Name, c.BaseURL, c.Protocol, c.Enabled = in.Name, in.BaseURL, in.Protocol, *in.Enabled
	if in.Key != "" {
		if !validText(in.Key, 4096) || strings.IndexFunc(in.Key, unicode.IsSpace) >= 0 {
			return "", fault.Field("api_key", "密钥不正确")
		}
		c.Secret = s.vault.Seal(nil, nil, []byte(in.Key), aad(c))
	}
	if len(c.Secret) == 0 {
		return "", fault.Field("api_key", "请填写 API Key")
	}
	c.Version++
	return c.ID, s.repo.SaveConnection(ctx, a, c)
}

type ModelInput struct {
	ConnectionID string               `json:"connection_id"`
	RemoteID     string               `json:"remote_id"`
	Name         string               `json:"name"`
	Kind         string               `json:"kind"`
	Protocol     string               `json:"protocol"`
	Enabled      *bool                `json:"enabled"`
	Overrides    catalog.Capabilities `json:"overrides"`
	Expected     int64                `json:"expected_version"`
}

// SaveModels validates the full selection before committing it in one transaction.
func (s *Service) SaveModels(ctx context.Context, a Scope, id string, items []ModelInput) ([]string, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return nil, err
	}
	if len(items) == 0 || len(items) > 200 || id != "" && len(items) != 1 || !validID(items[0].ConnectionID) {
		return nil, fault.Field("models", "请选择同一连接的 1 至 200 个模型")
	}
	c, err := s.repo.Connection(ctx, a, items[0].ConnectionID)
	if err != nil {
		return nil, err
	}
	models := make([]Model, 0, len(items))
	ids := make([]string, 0, len(items))
	for _, in := range items {
		in.RemoteID = strings.TrimSpace(in.RemoteID)
		in.Name = strings.TrimSpace(in.Name)
		if in.Name == "" {
			in.Name = in.RemoteID
		}
		if in.ConnectionID != c.ID || !validKind(in.Kind) || !validText(in.Name, 256) || !validText(in.RemoteID, 256) || in.Enabled == nil || in.RemoteID == "." || in.RemoteID == ".." {
			return nil, fault.Field("model", "请检查模型 ID、类型和名称")
		}
		m := Model{
			ID: uuid.NewString(), WorkspaceID: a.WorkspaceID, ConnectionID: c.ID,
			Name: in.Name, RemoteID: in.RemoteID, Kind: in.Kind, Protocol: in.Protocol,
			Enabled: *in.Enabled, Overrides: in.Overrides, Version: 1,
		}
		if protocol.Kind(m.EffectiveProtocol(c)) != m.Kind {
			return nil, fault.New(fault.Validation, "MODEL_PROTOCOL", "请选择与模型类型匹配的协议")
		}
		if err := in.Overrides.Validate(m.Kind); err != nil {
			return nil, fault.Field("overrides", err.Error())
		}
		if id != "" {
			old, _, err := s.repo.Resolve(ctx, a, id, "")
			if err != nil {
				return nil, err
			}
			if old.ConnectionID != c.ID || old.Kind != m.Kind || old.RemoteID != m.RemoteID {
				return nil, fault.Field("model", "模型 ID、连接和类型不可修改")
			}
			if old.Version != in.Expected {
				return nil, Conflict()
			}
			m.ID = id
			m.Version = old.Version + 1
			m.Baseline = old.Baseline
		} else if in.Expected != 0 {
			return nil, Conflict()
		}
		if caps, ok := catalog.Lookup(c.Provider, m.RemoteID, m.Kind); ok {
			m.Baseline = caps
		}
		models = append(models, m)
		ids = append(ids, m.ID)
	}
	return ids, s.repo.SaveModels(ctx, a, models, c.Version)
}

func (s *Service) Remove(ctx context.Context, a Scope, resource, id string, version int64) error {
	if err := s.authorize(ctx, a, true); err != nil {
		return err
	}
	if version <= 0 {
		return fault.Field("expected_version", "请指定版本")
	}
	return s.repo.Remove(ctx, a, resource, id, version)
}

type DefaultInput struct {
	Kind     string `json:"kind"`
	ID       string `json:"model_id"`
	Previous string `json:"previous_id"`
}

func (s *Service) SetDefault(ctx context.Context, a Scope, in DefaultInput) error {
	if err := s.authorize(ctx, a, true); err != nil {
		return err
	}
	if !validKind(in.Kind) || in.ID != "" && !validID(in.ID) || in.Previous != "" && !validID(in.Previous) {
		return fault.Field("model_id", "模型类型或 ID 无效")
	}
	return s.repo.SetDefault(ctx, a, Binding{a.WorkspaceID, in.Kind, in.ID}, in.Previous)
}

func (s *Service) Discover(ctx context.Context, a Scope, id string) ([]string, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return nil, err
	}
	c, err := s.repo.Connection(ctx, a, id)
	if err != nil {
		return nil, err
	}
	if !c.Enabled {
		return nil, disabled()
	}
	ep, err := s.endpoint(c)
	if err != nil {
		return nil, err
	}
	return s.client.Discover(ctx, ep)
}
