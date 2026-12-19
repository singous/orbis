// Package protocol implements the wire formats used by workspace models.
package protocol

import (
	"context"
	"encoding/json"
	"io"
)

const (
	Chat      = "llm"
	Embedding = "embedding"
	Rerank    = "rerank"
	ASR       = "asr"
)

type Format struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Name string `json:"name"`
}

var Formats = []Format{
	{"chat", Chat, "OpenAI Chat Completions"},
	{"responses", Chat, "OpenAI Responses"},
	{"anthropic", Chat, "Anthropic Messages"},
	{"gemini", Chat, "Gemini Generate Content"},
	{"dashscope", Chat, "百炼 DashScope"},
	{"ark", Chat, "火山方舟 Chat"},
	{"tokenhub", Chat, "腾讯云 TokenHub"},
	{"embedding", Embedding, "OpenAI Embeddings"},
	{"gemini-embedding", Embedding, "Gemini Embeddings"},
	{"dashscope-embedding", Embedding, "百炼文本向量"},
	{"dashscope-multimodal", Embedding, "百炼多模态向量"},
	{"ark-embedding", Embedding, "火山方舟多模态向量"},
	{"cohere-embedding", Embedding, "Cohere Embed"},
	{"jina-embedding", Embedding, "Jina Embeddings"},
	{"voyage-embedding", Embedding, "Voyage Embeddings"},
	{"rerank", Rerank, "Cohere Rerank"},
	{"dashscope-rerank", Rerank, "百炼重排序"},
	{"jina-rerank", Rerank, "Jina Rerank"},
	{"voyage-rerank", Rerank, "Voyage Rerank"},
	{"nim-rerank", Rerank, "NVIDIA NIM Rank"},
	{"silicon-rerank", Rerank, "硅基流动 Rerank"},
	{"transcription", ASR, "OpenAI Audio Transcriptions"},
	{"qwen-asr", ASR, "百炼 Qwen-ASR"},
	{"doubao-asr", ASR, "豆包录音文件极速版"},
	{"glm-asr", ASR, "智谱 GLM-ASR"},
}

func Kind(id string) string {
	for _, f := range Formats {
		if f.ID == id {
			return f.Kind
		}
	}
	return ""
}

// Endpoint is resolved by the server. It never crosses the HTTP response boundary.
type Endpoint struct {
	BaseURL, Protocol, Provider, Model string
	Key                                string `json:"-"`
}

type Message struct {
	Role      string
	Text      string
	Image     string // data URL
	ToolID    string
	Calls     []Call
	Reasoning string
}

type Tool struct {
	Name, Description string
	Parameters        json.RawMessage
}

type Call struct{ ID, Name, Arguments string }

type Conversation struct {
	Messages    []Message
	MaxTokens   int
	Temperature *float64
	Thinking    *bool
	JSON        bool
	Schema      json.RawMessage
	Tools       []Tool
}

type Chunk struct {
	Text, Reasoning string
	Calls           []Call
}

type Audio struct {
	Content    io.Reader
	Format     string
	DurationMS *int64
}

type Rank struct {
	Index int     `json:"index"`
	Score float64 `json:"relevance_score"`
}

type Tokens struct {
	Input  *int64
	Output *int64
	Cached *int64
}

type Result struct {
	Chunk
	Tokens
	// Incomplete marks a non-streaming reply that stopped before completion.
	// Consumers may keep usage without treating partial text as a final answer.
	Incomplete bool
	Vectors    [][]float64
	Ranks      []Rank
	AudioMS    *int64
}

type Request struct {
	Conversation
	OnChunk        func(Chunk) error
	Inputs         []string
	Query          string
	QueryEmbedding bool
	Audio          *Audio
}

// Client permits isolated contract tests without relaxing the production network policy.
type Client interface {
	Discover(context.Context, Endpoint) ([]string, error)
	Invoke(context.Context, Endpoint, Request) (Result, error)
}
