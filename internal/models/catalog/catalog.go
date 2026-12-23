// Package catalog owns the bundled presets, independent of remote model discovery.
package catalog

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"

	"orbis.local/orbis/internal/models/protocol"
)

type Provider struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	URL     string `json:"base_url"`
	Default string `json:"protocol"`
}

var Providers = []Provider{
	{"custom", "自定义", "", "chat"},
	{"openai", "OpenAI", "https://api.openai.com/v1", "chat"},
	{"anthropic", "Anthropic", "https://api.anthropic.com/v1", "anthropic"},
	{"gemini", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta", "gemini"},
	{"deepseek", "DeepSeek", "https://api.deepseek.com/v1", "chat"},
	{"aliyun", "阿里云百炼", "https://dashscope.aliyuncs.com/api/v1", "dashscope"},
	{"ark", "火山方舟", "https://ark.cn-beijing.volces.com/api/v3", "ark"},
	{"doubao", "豆包语音", "https://openspeech.bytedance.com/api/v3", "doubao-asr"},
	{"tencent", "腾讯云 TokenHub", "https://tokenhub.tencentmaas.com/v1", "tokenhub"},
	{"baidu", "百度千帆", "https://qianfan.baidubce.com/v2", "chat"},
	{"zhipu", "智谱 AI", "https://open.bigmodel.cn/api/paas/v4", "chat"},
	{"moonshot", "月之暗面", "https://api.moonshot.cn/v1", "chat"},
	{"minimax", "MiniMax", "https://api.minimaxi.com/v1", "chat"},
	{"mimo", "小米 MiMo", "https://api.xiaomimimo.com/v1", "chat"},
	{"siliconflow", "硅基流动", "https://api.siliconflow.cn/v1", "chat"},
	{"modelscope", "魔搭社区", "https://api-inference.modelscope.cn/v1", "chat"},
	{"yi", "零一万物", "https://api.lingyiwanwu.com/v1", "chat"},
	{"baichuan", "百川智能", "https://api.baichuan-ai.com/v1", "chat"},
	{"spark", "讯飞星火", "https://spark-api-open.xf-yun.com/v1", "chat"},
	{"azure", "Azure OpenAI", "", "chat"},
	{"xai", "xAI", "https://api.x.ai/v1", "chat"},
	{"mistral", "Mistral AI", "https://api.mistral.ai/v1", "chat"},
	{"cohere", "Cohere", "https://api.cohere.com/v2", "rerank"},
	{"jina", "Jina AI", "https://api.jina.ai/v1", "jina-embedding"},
	{"voyage", "Voyage AI", "https://api.voyageai.com/v1", "voyage-embedding"},
	{"groq", "Groq", "https://api.groq.com/openai/v1", "chat"},
	{"together", "Together AI", "https://api.together.xyz/v1", "chat"},
	{"fireworks", "Fireworks AI", "https://api.fireworks.ai/inference/v1", "chat"},
	{"nvidia", "NVIDIA NIM", "https://integrate.api.nvidia.com/v1", "chat"},
	{"openrouter", "OpenRouter", "https://openrouter.ai/api/v1", "chat"},
	{"huggingface", "Hugging Face", "https://router.huggingface.co/v1", "chat"},
}

func Known(id string) bool {
	for _, p := range Providers {
		if p.ID == id {
			return true
		}
	}
	return false
}

// Nil means unknown or inherited. An explicit false is a durable override.
type Capabilities struct {
	Context    *int  `json:"context_window,omitempty"`
	Output     *int  `json:"max_output,omitempty"`
	Dimensions *int  `json:"dimensions,omitempty"`
	Vision     *bool `json:"vision,omitempty"`
	Tools      *bool `json:"tools,omitempty"`
	JSON       *bool `json:"structured_output,omitempty"`
	Thinking   *bool `json:"thinking,omitempty"`
	Stream     *bool `json:"stream,omitempty"`
}

func (c Capabilities) Validate(kind string) error {
	for _, n := range []*int{c.Context, c.Output, c.Dimensions} {
		if n != nil && (*n <= 0 || *n > 1<<30) {
			return fmt.Errorf("参数必须为正整数且不超过 1073741824")
		}
	}
	if c.Dimensions != nil && kind != protocol.Embedding {
		return fmt.Errorf("只有向量模型可以设置向量维度")
	}
	if kind != protocol.Chat && (c.Output != nil || c.Tools != nil || c.JSON != nil || c.Thinking != nil || c.Stream != nil) {
		return fmt.Errorf("包含非语言模型不可用的能力")
	}
	if kind != protocol.Chat && kind != protocol.Embedding && c.Vision != nil {
		return fmt.Errorf("当前模型类型不支持视觉参数")
	}
	if kind == protocol.ASR && c.Context != nil {
		return fmt.Errorf("语音识别模型不使用上下文窗口")
	}
	return nil
}

type Entry struct {
	Provider     string       `json:"provider"`
	ID           string       `json:"remote_id"`
	Protocol     string       `json:"protocol"`
	Capabilities Capabilities `json:"capabilities"`
}

//go:embed models.json
var data []byte

var Entries = load()

func load() []Entry {
	var entries []Entry
	d := json.NewDecoder(strings.NewReader(string(data)))
	d.DisallowUnknownFields()
	if err := d.Decode(&entries); err != nil {
		panic(err)
	}
	seen := map[string]bool{}
	for _, e := range entries {
		kind := protocol.Kind(e.Protocol)
		key := e.Provider + "|" + kind + "|" + e.ID
		if !Known(e.Provider) || e.Provider == "custom" || kind == "" || e.ID == "" || seen[key] || e.Capabilities.Validate(kind) != nil {
			panic("invalid bundled model: " + key)
		}
		seen[key] = true
	}
	return entries
}

func Lookup(provider, id, kind string) (Capabilities, bool) {
	for _, e := range Entries {
		if e.Provider == provider && e.ID == id && protocol.Kind(e.Protocol) == kind {
			return e.Capabilities, true
		}
	}
	return Capabilities{}, false
}
