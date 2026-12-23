package protocol

import (
	"bufio"
	"encoding/json"
	"io"
	"strings"
)

func obj(v any) object { m, _ := v.(object); return m }

func arr(v any) []any { s, _ := v.([]any); return s }

func first(v any) object {
	if s := arr(v); len(s) > 0 {
		return obj(s[0])
	}
	return nil
}

func str(v any) string { s, _ := v.(string); return s }

func num(v any) int { f, _ := v.(float64); return int(f) }

func count(v object, keys ...string) *int64 {
	for _, k := range keys {
		if f, ok := v[k].(float64); ok && f >= 0 && f < 1<<53 && float64(int64(f)) == f {
			n := int64(f)
			return &n
		}
	}
	return nil
}

func usage(v object) Tokens {
	u := obj(v["usage"])
	if u == nil {
		u = obj(v["usageMetadata"])
	}
	if u == nil {
		u = obj(obj(v["meta"])["billed_units"])
	}
	if nested := obj(u["tokens"]); nested != nil {
		u = nested
	}
	t := Tokens{Input: count(u, "prompt_tokens", "input_tokens", "promptTokenCount", "text_tokens"), Output: count(u, "completion_tokens", "output_tokens", "candidatesTokenCount"), Cached: count(u, "cache_read_input_tokens", "cachedContentTokenCount", "prompt_cache_hit_tokens")}

	if t.Input != nil {
		if cacheRead := count(u, "cache_read_input_tokens"); cacheRead != nil {
			*t.Input += *cacheRead
		}
		if cacheWrite := count(u, "cache_creation_input_tokens"); cacheWrite != nil {
			*t.Input += *cacheWrite
		}
	}
	if t.Output != nil {
		if thoughts := count(u, "thoughtsTokenCount"); thoughts != nil {
			*t.Output += *thoughts
		}
	}
	for _, k := range []string{"prompt_tokens_details", "input_tokens_details"} {
		if n := count(obj(u[k]), "cached_tokens"); n != nil {
			t.Cached = n
		}
	}
	return t
}

func (t *Tokens) merge(v Tokens) {
	if v.Input != nil {
		t.Input = v.Input
	}
	if v.Output != nil {
		t.Output = v.Output
	}
	if v.Cached != nil {
		t.Cached = v.Cached
	}
}

func args(v any) string { b, _ := json.Marshal(v); return string(b) }

func parts(c *Chunk, v any) {
	c.Text += str(v)
	for _, raw := range arr(v) {
		part := obj(raw)
		if part["thought"] == true {
			c.Reasoning += str(part["text"])
		} else {
			c.Text += str(part["text"])
		}
		c.Reasoning += str(part["thinking"])
		if part["type"] == "tool_use" {
			c.Calls = append(c.Calls, Call{str(part["id"]), str(part["name"]), args(part["input"])})
		}
		if call := obj(part["functionCall"]); call != nil {
			id := str(call["id"])
			if id == "" {
				id = str(call["name"])
			}
			c.Calls = append(c.Calls, Call{id, str(call["name"]), args(call["args"])})
		}
	}
}

func parseChat(v object) (Result, error) {
	r := Result{Tokens: usage(v), Incomplete: v["status"] == "incomplete"}
	if v["error"] != nil || v["status"] == "failed" || r.Incomplete {
		return r, invalid()
	}
	if output := obj(v["output"]); output != nil {
		v = output
	}
	choice, candidate := first(v["choices"]), first(v["candidates"])
	r.Incomplete = choice["finish_reason"] == "length" || v["stop_reason"] == "max_tokens" || candidate["finishReason"] == "MAX_TOKENS"
	if m := obj(choice["message"]); m != nil {
		parts(&r.Chunk, m["content"])
		r.Reasoning = str(m["reasoning_content"])
		for _, x := range arr(m["tool_calls"]) {
			f := obj(obj(x)["function"])
			r.Calls = append(r.Calls, Call{str(obj(x)["id"]), str(f["name"]), str(f["arguments"])})
		}
	}
	parts(&r.Chunk, v["content"])
	parts(&r.Chunk, obj(candidate["content"])["parts"])
	for _, x := range arr(v["output"]) {
		item := obj(x)
		parts(&r.Chunk, item["content"])
		if item["type"] == "function_call" {
			r.Calls = append(r.Calls, Call{str(item["call_id"]), str(item["name"]), str(item["arguments"])})
		}
	}
	for _, call := range r.Calls {
		if call.Name == "" || !json.Valid([]byte(call.Arguments)) {
			return r, invalid()
		}
	}
	if r.Text == "" && len(r.Calls) == 0 && r.Reasoning == "" {
		return r, invalid()
	}
	return r, nil
}

type assembler struct {
	result         Result
	text, thinking strings.Builder
	ended          bool
}

func (a *assembler) call(index int, delta Call) error {
	if index < 0 || index >= 128 {
		return invalid()
	}
	for len(a.result.Calls) <= index {
		a.result.Calls = append(a.result.Calls, Call{})
	}
	call := &a.result.Calls[index]
	if delta.ID != "" {
		call.ID = delta.ID
	}
	call.Name += delta.Name
	call.Arguments += delta.Arguments
	return nil
}

func (a *assembler) event(v object) (Chunk, error) {
	var c Chunk
	a.result.Tokens.merge(usage(v))
	if v["error"] != nil || v["type"] == "error" || v["type"] == "response.failed" || v["type"] == "response.incomplete" {
		return c, invalid()
	}
	switch v["type"] {
	case "response.output_text.delta":
		c.Text = str(v["delta"])
	case "response.reasoning_summary_text.delta":
		c.Reasoning = str(v["delta"])
	case "response.output_item.added":
		item := obj(v["item"])
		if item["type"] == "function_call" {
			return c, a.call(num(v["output_index"]), Call{str(item["call_id"]), str(item["name"]), str(item["arguments"])})
		}
	case "response.function_call_arguments.delta":
		return c, a.call(num(v["output_index"]), Call{Arguments: str(v["delta"])})
	case "response.completed":
		a.result.Tokens.merge(usage(obj(v["response"])))
		a.ended = true
	case "message_start":
		a.result.Tokens.merge(usage(obj(v["message"])))
	case "content_block_start":
		b := obj(v["content_block"])
		if b["type"] == "tool_use" {
			return c, a.call(num(v["index"]), Call{ID: str(b["id"]), Name: str(b["name"])})
		}
	case "content_block_delta":
		d := obj(v["delta"])
		c.Text = str(d["text"])
		c.Reasoning = str(d["thinking"])
		if s := str(d["partial_json"]); s != "" {
			return c, a.call(num(v["index"]), Call{Arguments: s})
		}
	case "message_stop":
		a.ended = true
	}
	if candidate := first(v["candidates"]); candidate != nil {
		parts(&c, obj(candidate["content"])["parts"])
		if str(candidate["finishReason"]) != "" {
			a.ended = true
		}
		for _, call := range c.Calls {
			a.result.Calls = append(a.result.Calls, call)
		}
		c.Calls = nil
	}
	if output := obj(v["output"]); output != nil {
		v = output
	}
	if choice := first(v["choices"]); choice != nil {
		if reason := str(choice["finish_reason"]); reason != "" && reason != "null" {
			a.ended = true
		}
		d := obj(choice["delta"])
		if d == nil {
			d = obj(choice["message"])
		}
		parts(&c, d["content"])
		c.Reasoning = str(d["reasoning_content"])
		for _, x := range arr(d["tool_calls"]) {
			call := obj(x)
			f := obj(call["function"])
			if err := a.call(num(call["index"]), Call{str(call["id"]), str(f["name"]), str(f["arguments"])}); err != nil {
				return c, err
			}
		}
	}
	return c, nil
}

// Only a complete protocol event or terminator can finish a stream. A dropped connection is not success.
func readStream(body io.Reader, emit func(Chunk) error) (Result, error) {
	limit := &io.LimitedReader{R: body, N: maxResponse + 1}
	scan := bufio.NewScanner(limit)
	scan.Buffer(make([]byte, 8192), maxResponse)
	var a assembler
	var data []string
	consume := func() error {
		if len(data) == 0 {
			return nil
		}
		s := strings.Join(data, "\n")
		data = nil
		if s == "[DONE]" {
			a.ended = true
			return nil
		}
		var v object
		if json.Unmarshal([]byte(s), &v) != nil {
			return invalid()
		}
		chunk, err := a.event(v)
		if err != nil {
			return err
		}
		if chunk.Text != "" || chunk.Reasoning != "" {
			a.text.WriteString(chunk.Text)
			a.thinking.WriteString(chunk.Reasoning)
			return emit(chunk)
		}
		return nil
	}
	for scan.Scan() {
		line := scan.Text()
		if line == "" {
			if err := consume(); err != nil {
				return a.result, err
			}
		} else if after, ok := strings.CutPrefix(line, "data:"); ok {
			data = append(data, strings.TrimSpace(after))
		}
	}
	if err := consume(); err != nil {
		return a.result, err
	}
	if scan.Err() != nil || limit.N == 0 || !a.ended {
		return a.result, invalid()
	}
	a.result.Text = a.text.String()
	a.result.Reasoning = a.thinking.String()
	calls := a.result.Calls[:0]
	for _, call := range a.result.Calls {
		if call.Name != "" {
			if call.Arguments == "" {
				call.Arguments = "{}"
			}
			if !json.Valid([]byte(call.Arguments)) {
				return a.result, invalid()
			}
			calls = append(calls, call)
		}
	}
	a.result.Calls = calls
	if len(calls) > 0 {
		return a.result, emit(Chunk{Calls: calls})
	}
	if a.result.Text == "" && a.result.Reasoning == "" {
		return a.result, invalid()
	}
	return a.result, nil
}
