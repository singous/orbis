package models

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"strings"
	"time"

	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
)

// Synthetic “one, two, three” sample, mono 16 kHz PCM16, generated offline with meSpeak.
//
//go:embed probe.wav
var sample []byte

const redSquare = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAYElEQVR4nO3PwQkAIBDAMAX3H/lwCB9BaCZo96y/HR3wqgGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQHtAgK6AfwYG1VIAAAAAElFTkSuQmCC"

type ProbeResult struct {
	DurationMS int64  `json:"duration_ms"`
	Dimensions int    `json:"dimensions,omitempty"`
	Feature    string `json:"feature,omitempty"`
	Supported  *bool  `json:"supported,omitempty"`
}

// Probe never accepts arbitrary prompts. Each explicit detection tests exactly one feature.
func (s *Service) Probe(ctx context.Context, a Scope, id, feature string) (ProbeResult, error) {
	if err := s.authorize(ctx, a, true); err != nil {
		return ProbeResult{}, err
	}
	m, c, err := s.repo.Resolve(ctx, a, id, "")
	if err != nil {
		return ProbeResult{}, err
	}
	return s.probe(ctx, a, m, c, feature)
}

func (s *Service) probe(ctx context.Context, a Scope, m Model, c Connection, feature string) (ProbeResult, error) {
	t := Target{Scope: a, ID: m.ID, Source: "test"}
	if feature != "" {
		t.Source = "detection"
		if m.Kind != protocol.Chat {
			return ProbeResult{}, mismatch()
		}
	}
	var r protocol.Request
	switch m.Kind {
	case protocol.Chat:
		msg := protocol.Message{Role: "user", Text: "Respond with OK."}
		r.MaxTokens = 256
		switch feature {
		case "":
		case "tools":
			msg.Text = "Use the check tool now."
			r.Tools = []protocol.Tool{{Name: "check", Description: "Verify this connection"}}
		case "structured_output":
			msg.Text = `Return the JSON object {"ok":true}.`
			r.JSON = true
			r.Schema = json.RawMessage(`{"type":"object","properties":{"ok":{"type":"boolean"}},"required":["ok"],"additionalProperties":false}`)
		case "vision":
			msg.Text = "Respond with the single English word for this image's color."
			msg.Image = redSquare
		case "stream":
			r.OnChunk = func(protocol.Chunk) error { return nil }
		case "thinking":
			on := true
			r.Thinking = &on
			r.MaxTokens = 2048
			msg.Text = "Calculate 37 times 71."
		default:
			return ProbeResult{}, fault.Field("feature", "不支持检测此能力")
		}
		r.Messages = []protocol.Message{msg}
	case protocol.Embedding:
		r.Inputs = []string{"Orbis"}
	case protocol.Rerank:
		r.Query = "apple"
		r.Inputs = []string{"apple", "boat"}
	case protocol.ASR:
		ms := int64(len(sample)-44) * 1000 / 32000
		r.Audio = &protocol.Audio{Content: bytes.NewReader(sample), Format: "wav", DurationMS: &ms}
	}
	started := time.Now()
	out, err := s.invoke(ctx, t, m, c, r)
	if err != nil {
		return ProbeResult{}, err
	}
	report := ProbeResult{DurationMS: time.Since(started).Milliseconds(), Feature: feature}
	if len(out.Vectors) > 0 {
		report.Dimensions = len(out.Vectors[0])
	}
	if feature == "" {
		return report, nil
	}
	ok := false
	switch feature {
	case "stream":
		ok = out.Text != ""
	case "tools":
		ok = len(out.Calls) > 0 && out.Calls[0].Name == "check"
	case "vision":
		ok = strings.ToLower(strings.Trim(out.Text, " .!\n\t")) == "red"
	case "thinking":
		ok = out.Reasoning != ""
	case "structured_output":
		var v struct{ OK bool }
		ok = json.Unmarshal([]byte(out.Text), &v) == nil && v.OK
	}
	if !ok {
		return report, fault.New(fault.Validation, "MODEL_INCONCLUSIVE", "未取得足够证据，保留原能力设置")
	}
	report.Supported = &ok
	return report, s.repo.Detection(ctx, a, Detection{m.ID, m.Version, c.Version, feature, ok, s.clock.Now().UnixMilli()})
}
