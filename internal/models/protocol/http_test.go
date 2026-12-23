package protocol

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"testing"
)

func TestPublicEndpointPolicy(t *testing.T) {
	for _, s := range []string{"127.0.0.1", "0.0.0.0", "10.0.0.1", "169.254.169.254", "100.64.0.1", "::", "::ffff:127.0.0.1", "2001:db8::1", "64:ff9b::7f00:1", "::1", "ff00::1", "fc00::1", "192.0.2.1"} {
		if public(netip.MustParseAddr(s)) {
			t.Errorf("allowed %s", s)
		}
	}
	for _, s := range []string{"http://1.1.1.1", "https://user@1.1.1.1", "https://1.1.1.1/?key=abc", "https://localhost", "https://[::1]/v1", "https://1.1.1.1/#auth"} {
		if ValidateURL(t.Context(), s) == nil {
			t.Errorf("allowed %s", s)
		}
	}
	if _, err := dialPublic(t.Context(), "tcp", "127.0.0.1:80"); err == nil {
		t.Fatal("loopback not blocked at dial")
	}
	if !public(netip.MustParseAddr("2606:4700:4700::1111")) {
		t.Fatal("rejects global unicast")
	}
}

func TestEveryWireFormat(t *testing.T) {
	type fixture struct{ path, auth, output string }
	const chat = `{"choices":[{"message":{"content":"OK"}}],"usage":{"prompt_tokens":1,"completion_tokens":2}}`
	const vec = `{"data":[{"index":0,"embedding":[1,2]}]}`
	const ranks = `{"results":[{"index":0,"relevance_score":0.98}]}`
	const trans = `{"text":"OK"}`
	fixtures := map[string]fixture{
		"chat":                 {"/chat/completions", "", chat},
		"ark":                  {"/chat/completions", "", chat},
		"tokenhub":             {"/chat/completions", "", chat},
		"anthropic":            {"/messages", "x-api-key", `{"content":[{"type":"text","text":"OK"}]}`},
		"gemini":               {"/models/test:generateContent", "x-goog-api-key", `{"candidates":[{"content":{"parts":[{"text":"OK"}]}}]}`},
		"responses":            {"/responses", "", `{"output":[{"type":"message","content":[{"type":"output_text","text":"OK"}]}]}`},
		"dashscope":            {"/services/aigc/text-generation/generation", "", `{"output":{"choices":[{"message":{"content":"OK"}}]}}`},
		"embedding":            {"/embeddings", "", vec},
		"jina-embedding":       {"/embeddings", "", vec},
		"voyage-embedding":     {"/embeddings", "", vec},
		"gemini-embedding":     {"/models/test:batchEmbedContents", "x-goog-api-key", `{"embeddings":[{"values":[1,2]}]}`},
		"cohere-embedding":     {"/embed", "", `{"embeddings":{"float":[[1,2]]}}`},
		"ark-embedding":        {"/embeddings/multimodal", "", `{"data":{"embedding":[1,2]}}`},
		"dashscope-embedding":  {"/services/embeddings/text-embedding/text-embedding", "", `{"output":{"embeddings":[{"text_index":0,"embedding":[1,2]}]}}`},
		"dashscope-multimodal": {"/services/embeddings/multimodal-embedding/multimodal-embedding", "", `{"output":{"embeddings":[{"embedding":[1,2]}]}}`},
		"rerank":               {"/rerank", "", ranks},
		"silicon-rerank":       {"/rerank", "", ranks},
		"voyage-rerank":        {"/rerank", "", `{"data":[{"index":0,"relevance_score":0.8}]}`},
		"jina-rerank":          {"/rerank", "", ranks},
		"nim-rerank":           {"/ranking", "", `{"rankings":[{"index":0,"logit":0.25}]}`},
		"dashscope-rerank":     {"/services/rerank/text-rerank/text-rerank", "", `{"output":{"results":[{"index":0,"relevance_score":0.9}]}}`},
		"transcription":        {"/audio/transcriptions", "", trans},
		"glm-asr":              {"/audio/transcriptions", "", trans},
		"qwen-asr":             {"/services/aigc/multimodal-generation/generation", "", `{"output":{"choices":[{"message":{"content":[{"text":"OK"}]}}]}}`},
		"doubao-asr":           {"/auc/bigmodel/recognize/flash", "X-Api-Key", `{"result":{"text":"OK"},"audio_info":{"duration":1000}}`},
	}
	for _, format := range Formats {
		t.Run(format.ID, func(t *testing.T) {
			f, ok := fixtures[format.ID]
			if !ok {
				t.Fatal("uncovered protocol")
			}
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				if req.URL.Path != f.path || req.Method != "POST" {
					t.Errorf("unexpected request: %s %s", req.Method, req.URL.Path)
				}
				if f.auth == "" {
					if req.Header.Get("Authorization") != "Bearer synthetic" {
						t.Error("missing bearer")
					}
				} else if req.Header.Get(f.auth) != "synthetic" || req.Header.Get("Authorization") != "" {
					t.Error("bad key placement")
				}
				if format.ID == "transcription" || format.ID == "glm-asr" {
					file, header, err := req.FormFile("file")
					if err != nil {
						t.Error(err)
						return
					}
					defer file.Close()
					if header.Filename != "audio.wav" || req.FormValue("model") != "test" {
						t.Error("invalid multipart")
					}
				} else {
					var v object
					if err := json.NewDecoder(req.Body).Decode(&v); err != nil {
						t.Error(err)
					}
					switch format.ID {
					case "gemini", "gemini-embedding":
						if v["contents"] == nil && v["requests"] == nil {
							t.Error("empty Gemini content")
						}
					case "doubao-asr":
						if req.Header.Get("X-Api-Resource-Id") != "test" || obj(v["audio"])["data"] == nil {
							t.Error("invalid file or resource")
						}
					default:
						if v["model"] != "test" {
							t.Error("lost remote model")
						}
					}
				}
				io.WriteString(w, f.output)
			}))
			defer srv.Close()
			client := httpClient{http: srv.Client()}
			r := Request{Conversation: Conversation{Messages: []Message{{Role: "user", Text: "Hi"}}}, Inputs: []string{"test"}, Query: "test", Audio: &Audio{Content: strings.NewReader("audio"), Format: "wav"}}
			res, err := client.Invoke(t.Context(), Endpoint{BaseURL: srv.URL, Key: "synthetic", Protocol: format.ID, Model: "test"}, r)
			if err != nil {
				t.Fatal(err)
			}
			switch format.Kind {
			case Chat, ASR:
				if res.Text != "OK" {
					t.Error(res)
				}
			case Embedding:
				if len(res.Vectors) != 1 || !slices.Equal(res.Vectors[0], []float64{1, 2}) {
					t.Error(res)
				}
			case Rerank:
				if len(res.Ranks) != 1 || res.Ranks[0].Score <= 0 {
					t.Error(res)
				}
			}
		})
	}
}

func TestStreamIntegrity(t *testing.T) {
	streams := []string{
		"data: " + `{"choices":[{"delta":{"content":"OK"}}]}` + "\n\ndata: [DONE]\n\n",
		"data: " + `{"type":"content_block_delta","delta":{"text":"OK"}}` + "\n\ndata: " + `{"type":"message_stop"}` + "\n\n",
		"data: " + `{"type":"response.output_text.delta","delta":"OK"}` + "\n\ndata: " + `{"type":"response.completed","response":{"usage":{"input_tokens":0}}}` + "\n\n",
		"data: " + `{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"OK"}]}}]}` + "\n\n",
		"data: " + `{"output":{"choices":[{"message":{"content":"OK"},"finish_reason":"stop"}]}}` + "\n\n",
	}
	for _, stream := range streams {
		var chunks []string
		result, err := readStream(strings.NewReader(stream), func(c Chunk) error { chunks = append(chunks, c.Text); return nil })
		if err != nil || result.Text != "OK" || strings.Join(chunks, "") != "OK" {
			t.Errorf("invalid stream %q, %v", stream, err)
		}
	}
	for _, stream := range []string{"data: [DONE]\n\n", "data: null\n\n", "data: " + `{"choices":[{"delta":{"content":"partial"}}]}` + "\n\n"} {
		if _, err := readStream(strings.NewReader(stream), func(Chunk) error { return nil }); err == nil {
			t.Error("accepted incomplete stream")
		}
	}
	if _, err := readStream(strings.NewReader(streams[0]), func(Chunk) error { return context.Canceled }); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestToolCallAssembly(t *testing.T) {
	body := `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"q","function":{"name":"check","arguments":"{"}}]}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"}"}}]},"finish_reason":"tool_calls"}]}

data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"prompt_tokens_details":{"cached_tokens":1}}}

data: [DONE]

`
	result, err := readStream(strings.NewReader(body), func(c Chunk) error { return nil })
	if err != nil || len(result.Calls) != 1 || result.Calls[0].Arguments != "{}" || *result.Input != 3 || *result.Cached != 1 {
		t.Fatalf("%+v %v", result, err)
	}
}

func TestInvalidResponseAndSecretMasking(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Error(w, "synthetic-sensitive", 401) }))
	defer srv.Close()
	c := httpClient{srv.Client()}
	_, err := c.Discover(t.Context(), Endpoint{BaseURL: srv.URL, Key: "synthetic-sensitive"})
	if err == nil || strings.Contains(err.Error(), "sensitive") {
		t.Fatal("upstream credential leaked")
	}
	for _, bad := range []string{`{"data":[{"index":1,"embedding":[2]}]}`, `{"data":[{"embedding":[]}]}`, `{"results":[{"index":-1,"relevance_score":42}]}`} {
		var output object
		if err = json.Unmarshal([]byte(bad), &output); err != nil {
			t.Fatal(err)
		}
		if _, err = parseRetrieval(output, Request{Inputs: []string{"text"}}); err == nil {
			t.Fatal("accepted invalid embedding or rank")
		}
	}
}

func TestDiscoveryUsesOpaqueCursorsAndExactIDs(t *testing.T) {
	for _, tt := range []struct{ protocol, first, second, wantPath string }{
		{"dashscope", `{"output":{"total":2,"models":[{"model":"model-b","name":"display"}]}}`, `{"output":{"total":2,"models":[{"model":"model-a"}]}}`, "/models?page_no=2"},
		{"anthropic", `{"data":[{"id":"model-b"}],"has_more":true,"last_id":"x&y"}`, `{"data":[{"id":"model-a"}]}`, "/models?after_id=x%26y"},
		{"gemini", `{"models":[{"name":"models/model-b"}],"nextPageToken":"cursor"}`, `{"models":[{"name":"models/model-a"}]}`, "/models?pageSize=1000&pageToken=cursor"},
	} {
		t.Run(tt.protocol, func(t *testing.T) {
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.RequestURI == tt.wantPath {
					io.WriteString(w, tt.second)
				} else {
					io.WriteString(w, tt.first)
				}
			}))
			defer srv.Close()
			c := httpClient{srv.Client()}
			ids, err := c.Discover(t.Context(), Endpoint{Protocol: tt.protocol, BaseURL: srv.URL, Key: "synthetic"})
			if err != nil || !slices.Equal(ids, []string{"model-a", "model-b"}) {
				t.Fatal(ids, err)
			}
		})
	}
}

func TestUniqueFormatsAndCompatibleProviders(t *testing.T) {
	seen := map[string]bool{}
	for _, f := range Formats {
		if seen[f.ID] || f.Name == "" || Kind(f.ID) == "" {
			t.Errorf("invalid format %s", f.ID)
		}
		seen[f.ID] = true
	}
	for _, e := range []Endpoint{
		{Provider: "openai", Protocol: "chat"}, {Provider: "azure", Protocol: "responses"}, {Provider: "tencent", Protocol: "tokenhub"}, {Provider: "ark", Protocol: "ark"}, {Provider: "deepseek", Protocol: "chat"}, {Provider: "aliyun", Protocol: "dashscope"}, {Provider: "anthropic", Protocol: "anthropic"}, {Provider: "gemini", Protocol: "gemini"},
	} {
		t.Run(e.Provider, func(t *testing.T) {
			e.Model = "model-ID"
			h := make(http.Header)
			thinking := true
			r := Request{Conversation: Conversation{Tools: []Tool{{Name: "lookup"}}, Thinking: &thinking, Messages: []Message{{Role: "system", Text: "hello"}, {Role: "user", Text: "query", Image: "data:image/png;base64,YQ=="}}}, OnChunk: func(Chunk) error { return nil }}
			path, p, err := chatPayload(e, r, h)
			if err != nil || path == "" || h.Get("Accept") != "text/event-stream" {
				t.Fatal(path, err)
			}
			raw, err := json.Marshal(p)
			if err != nil {
				t.Fatal(err)
			}
			for _, expected := range []string{"hello", "query", "YQ==", "lookup", "model-ID"} {
				if !strings.Contains(string(raw)+path, expected) {
					t.Errorf("lost %s", expected)
				}
			}
			if e.Provider == "aliyun" && (!strings.Contains(path, "multimodal-generation") || h.Get("X-DashScope-SSE") != "enable") {
				t.Fatal("DashScope multimodal stream")
			}
		})
	}
}

func TestRetrievedVectorOrderAndValidation(t *testing.T) {
	for _, raw := range []string{
		`{"data":[{"index":-1,"embedding":[1]}]}`,
		`{"data":[{"index":0.5,"embedding":[1]}]}`,
		`{"data":[{"index":0,"embedding":["not a number"]}]}`,
	} {
		var v object
		if err := json.Unmarshal([]byte(raw), &v); err != nil {
			t.Fatal(err)
		}
		if _, err := parseRetrieval(v, Request{Inputs: []string{"a"}}); err == nil {
			t.Fatal(raw)
		}
	}
	var v object
	if err := json.Unmarshal([]byte(`{"data":[{"index":1,"embedding":[2]},{"index":0,"embedding":[1]}],"usage":{"total_tokens":3}}`), &v); err != nil {
		t.Fatal(err)
	}
	result, err := parseRetrieval(v, Request{Inputs: []string{"a", "b"}})
	if err != nil || result.Vectors[0][0] != 1 || result.Vectors[1][0] != 2 || *result.Input != 3 {
		t.Fatal(result, err)
	}
}

func TestNonStreamingCompletionSignals(t *testing.T) {
	for _, tc := range []struct {
		name    string
		json    string
		partial bool
	}{
		{"chat", `{"choices":[{"finish_reason":"length","message":{"content":"part"}}],"usage":{"completion_tokens":7}}`, true},
		{"nested", `{"output":{"choices":[{"finish_reason":"length","message":{"content":"part"}}]},"usage":{"output_tokens":7}}`, true},
		{"responses", `{"status":"incomplete","usage":{"output_tokens":7}}`, true},
		{"anthropic", `{"stop_reason":"max_tokens","content":[{"text":"part"}],"usage":{"output_tokens":7}}`, true},
		{"gemini", `{"candidates":[{"finishReason":"MAX_TOKENS","content":{"parts":[{"text":"part"}]}}],"usageMetadata":{"candidatesTokenCount":7}}`, true},
		{"complete", `{"choices":[{"finish_reason":"stop","message":{"content":"done"}}],"usage":{"completion_tokens":7}}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var body object
			if err := json.Unmarshal([]byte(tc.json), &body); err != nil {
				t.Fatal(err)
			}
			result, err := parseChat(body)
			if result.Incomplete != tc.partial || result.Output == nil || *result.Output != 7 || (err != nil) != (tc.name == "responses") {
				t.Fatalf("completion and usage: %+v, %v", result, err)
			}
		})
	}
}
