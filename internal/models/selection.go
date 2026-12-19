package models

import (
	"context"
	"encoding/json"
	"errors"

	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/platform/security"
)

// ChatSelection is safe to display in a confirmation. The version binds the
// deployment, including inherited limits that a catalog refresh can change.
type ChatSelection struct {
	ID, Name, Revision string
	MaxOutput          int
}

func selection(m Model, c Connection) (ChatSelection, error) {
	caps := m.Effective()
	raw, err := json.Marshal([]any{m.ID, m.Version, c.ID, c.Version, m.EffectiveProtocol(c), caps})
	if err != nil {
		return ChatSelection{}, err
	}
	v := ChatSelection{ID: m.ID, Name: c.Name + " · " + m.Name, Revision: security.Digest(string(raw))}
	if caps.Output != nil {
		v.MaxOutput = *caps.Output
	}
	return v, nil
}

// DefaultChat never probes a provider. A missing, disabled or unreadable
// connection leaves consumers free to show their ordinary editable drafts.
func (s *Service) DefaultChat(ctx context.Context, a Scope) (*ChatSelection, error) {
	if err := s.authorize(ctx, a, false); err != nil {
		return nil, err
	}
	if s.vault == nil {
		return nil, nil
	}
	m, c, err := s.repo.Resolve(ctx, a, "", protocol.Chat)
	if err != nil {
		var problem *fault.Error
		if errors.As(err, &problem) && problem.Kind == fault.NotFound {
			return nil, nil
		}
		return nil, err
	}
	if !m.Enabled || !c.Enabled || m.Kind != protocol.Chat || protocol.Kind(m.EffectiveProtocol(c)) != m.Kind {
		return nil, nil
	}
	if _, err := s.endpoint(c); err != nil {
		return nil, nil
	}
	v, err := selection(m, c)
	if err != nil {
		return nil, err
	}
	return &v, nil
}
