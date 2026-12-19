package protocol

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
)

func functionSpec(t Tool) object {
	p := t.Parameters
	if len(p) == 0 {
		p = json.RawMessage(`{"type":"object","properties":{}}`)
	}
	return object{"name": t.Name, "description": t.Description, "parameters": p}
}

func media(data string) (string, string, error) {
	prefix, b64, ok := strings.Cut(data, ",")
	if !ok || !strings.HasPrefix(prefix, "data:image/") || !strings.HasSuffix(prefix, ";base64") || b64 == "" {
		return "", "", unsupported()
	}
	return strings.TrimSuffix(prefix[5:], ";base64"), b64, nil
}

func chatPayload(e Endpoint, r Request, h http.Header) (string, object, error) {
	if len(r.Messages) == 0 {
		return "", nil, unsupported()
	}
	stream := r.OnChunk != nil
	if stream {
		h.Set("Accept", "text/event-stream")
	}
	switch e.Protocol {
	case "anthropic":
		return anthropic(e, r)
	case "gemini":
		return gemini(e, r)
	case "responses":
		return responses(e, r)
	}
	var msgs []object
	multimedia := e.Protocol == "dashscope" && strings.Contains(e.Model, "-vl")
	for _, m := range r.Messages {
		if m.Image != "" && e.Protocol == "dashscope" {
			multimedia = true
		}
	}
	for _, m := range r.Messages {
		msg := object{"role": m.Role, "content": m.Text}
		if multimedia {
			parts := []object{{"text": m.Text}}
			if m.Image != "" {
				parts = append(parts, object{"image": m.Image})
			}
			msg["content"] = parts
		} else if m.Image != "" {
			msg["content"] = []object{{"type": "text", "text": m.Text}, {"type": "image_url", "image_url": object{"url": m.Image}}}
		}
		if m.ToolID != "" {
			msg["tool_call_id"] = m.ToolID
		}
		if m.Reasoning != "" {
			msg["reasoning_content"] = m.Reasoning
		}
		if len(m.Calls) > 0 {
			calls := []object{}
			for _, call := range m.Calls {
				calls = append(calls, object{"id": call.ID, "type": "function", "function": object{"name": call.Name, "arguments": call.Arguments}})
			}
			msg["tool_calls"] = calls
		}
		msgs = append(msgs, msg)
	}
	opts := object{}
	if r.Temperature != nil {
		opts["temperature"] = *r.Temperature
	}
	if r.MaxTokens > 0 {
		field := "max_tokens"
		if e.Provider == "openai" || e.Provider == "azure" {
			field = "max_completion_tokens"
		}
		opts[field] = r.MaxTokens
	}
	if r.Thinking != nil {
		mode := "disabled"
		if *r.Thinking {
			mode = "enabled"
		}
		switch e.Provider {
		case "openai", "azure", "groq":
			effort := "none"
			if *r.Thinking {
				effort = "medium"
			}
			opts["reasoning_effort"] = effort
		case "deepseek", "ark", "tencent", "zhipu", "moonshot":
			opts["thinking"] = object{"type": mode}
		default:
			opts["enable_thinking"] = *r.Thinking
		}
	}
	if r.JSON {
		opts["response_format"] = object{"type": "json_object"}
		if len(r.Schema) > 0 && e.Protocol != "dashscope" && e.Provider == "openai" {
			opts["response_format"] = object{"type": "json_schema", "json_schema": object{"name": "result", "schema": r.Schema}}
		}
	}
	if len(r.Tools) > 0 {
		tools := []object{}
		for _, t := range r.Tools {
			tools = append(tools, object{"type": "function", "function": functionSpec(t)})
		}
		opts["tools"] = tools
	}
	if e.Protocol == "dashscope" {
		path := "/services/aigc/text-generation/generation"
		if multimedia {
			path = "/services/aigc/multimodal-generation/generation"
		}
		opts["result_format"] = "message"
		if stream {
			opts["incremental_output"] = true
			h.Set("X-DashScope-SSE", "enable")
		}
		return path, object{"model": e.Model, "input": object{"messages": msgs}, "parameters": opts}, nil
	}
	opts["model"] = e.Model
	opts["messages"] = msgs
	opts["stream"] = stream
	if stream {
		opts["stream_options"] = object{"include_usage": true}
	}
	return "/chat/completions", opts, nil
}

func responses(e Endpoint, r Request) (string, object, error) {
	var input []object
	for _, m := range r.Messages {
		if m.Role == "tool" {
			input = append(input, object{"type": "function_call_output", "call_id": m.ToolID, "output": m.Text})
			continue
		}
		if m.Text != "" || m.Image != "" {
			msg := object{"role": m.Role, "content": m.Text}
			if m.Image != "" {
				msg["content"] = []object{{"type": "input_text", "text": m.Text}, {"type": "input_image", "image_url": m.Image}}
			}
			input = append(input, msg)
		}
		for _, call := range m.Calls {
			input = append(input, object{"type": "function_call", "name": call.Name, "arguments": call.Arguments, "call_id": call.ID})
		}
	}
	p := object{"model": e.Model, "input": input, "stream": r.OnChunk != nil, "store": false}
	if r.JSON {
		p["text"] = object{"format": object{"type": "json_object"}}
		if len(r.Schema) > 0 {
			p["text"] = object{"format": object{"type": "json_schema", "name": "result", "schema": r.Schema}}
		}
	}
	if r.MaxTokens > 0 {
		p["max_output_tokens"] = r.MaxTokens
	}
	if r.Temperature != nil {
		p["temperature"] = *r.Temperature
	}
	if r.Thinking != nil {
		effort := "none"
		if *r.Thinking {
			effort = "medium"
		}
		p["reasoning"] = object{"effort": effort}
	}
	if len(r.Tools) > 0 {
		tools := []object{}
		for _, t := range r.Tools {
			f := functionSpec(t)
			f["type"] = "function"
			tools = append(tools, f)
		}
		p["tools"] = tools
	}
	return "/responses", p, nil
}

func anthropic(e Endpoint, r Request) (string, object, error) {
	p := object{"model": e.Model, "max_tokens": 4096, "stream": r.OnChunk != nil}
	if r.MaxTokens > 0 {
		p["max_tokens"] = r.MaxTokens
	}
	if r.Temperature != nil {
		p["temperature"] = *r.Temperature
	}
	if r.Thinking != nil && *r.Thinking {
		p["thinking"] = object{"type": "enabled", "budget_tokens": 1024}
	}
	if r.JSON {
		if len(r.Schema) == 0 {
			return "", nil, unsupported()
		}
		p["output_config"] = object{"format": object{"type": "json_schema", "schema": r.Schema}}
	}
	var messages, system []object
	for _, m := range r.Messages {
		role := m.Role
		if role == "system" {
			system = append(system, object{"type": "text", "text": m.Text})
			continue
		}
		var parts []object
		if role == "tool" {
			role = "user"
			parts = append(parts, object{"type": "tool_result", "tool_use_id": m.ToolID, "content": m.Text})
		} else if m.Text != "" {
			parts = append(parts, object{"type": "text", "text": m.Text})
		}
		if m.Image != "" {
			mime, b, err := media(m.Image)
			if err != nil {
				return "", nil, err
			}
			parts = append(parts, object{"type": "image", "source": object{"type": "base64", "media_type": mime, "data": b}})
		}
		for _, call := range m.Calls {
			parts = append(parts, object{"type": "tool_use", "id": call.ID, "name": call.Name, "input": json.RawMessage(call.Arguments)})
		}
		messages = append(messages, object{"role": role, "content": parts})
	}
	p["messages"] = messages
	if len(system) > 0 {
		p["system"] = system
	}
	if len(r.Tools) > 0 {
		var tools []object
		for _, t := range r.Tools {
			tools = append(tools, object{"name": t.Name, "description": t.Description, "input_schema": functionSpec(t)["parameters"]})
		}
		p["tools"] = tools
	}
	return "/messages", p, nil
}

func gemini(e Endpoint, r Request) (string, object, error) {
	path := "/models/" + url.PathEscape(e.Model) + ":generateContent"
	if r.OnChunk != nil {
		path = "/models/" + url.PathEscape(e.Model) + ":streamGenerateContent?alt=sse"
	}
	opts := object{}
	if r.JSON {
		opts["responseMimeType"] = "application/json"
		if len(r.Schema) > 0 {
			opts["responseJsonSchema"] = r.Schema
		}
	}
	if r.MaxTokens > 0 {
		opts["maxOutputTokens"] = r.MaxTokens
	}
	if r.Temperature != nil {
		opts["temperature"] = *r.Temperature
	}
	if r.Thinking != nil {
		budget := 0
		if *r.Thinking {
			budget = -1
		}
		opts["thinkingConfig"] = object{"thinkingBudget": budget, "includeThoughts": *r.Thinking}
	}
	p := object{"generationConfig": opts}
	var messages, system []object
	names := map[string]string{}
	for _, m := range r.Messages {
		role := m.Role
		if role == "system" {
			system = append(system, object{"text": m.Text})
			continue
		}
		if role == "assistant" {
			role = "model"
		}
		var parts []object
		if role == "tool" {
			role = "user"
			parts = append(parts, object{"functionResponse": object{"name": names[m.ToolID], "response": object{"result": m.Text}}})
		} else if m.Text != "" {
			parts = append(parts, object{"text": m.Text})
		}
		if m.Image != "" {
			mime, b, err := media(m.Image)
			if err != nil {
				return "", nil, err
			}
			parts = append(parts, object{"inlineData": object{"mimeType": mime, "data": b}})
		}
		for _, call := range m.Calls {
			names[call.ID] = call.Name
			parts = append(parts, object{"functionCall": object{"name": call.Name, "args": json.RawMessage(call.Arguments)}})
		}
		messages = append(messages, object{"role": role, "parts": parts})
	}
	p["contents"] = messages
	if len(system) > 0 {
		p["systemInstruction"] = object{"parts": system}
	}
	if len(r.Tools) > 0 {
		var defs []object
		for _, t := range r.Tools {
			defs = append(defs, functionSpec(t))
		}
		p["tools"] = []object{{"functionDeclarations": defs}}
	}
	return path, p, nil
}
