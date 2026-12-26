package protocol

import (
	"net/url"
	"strings"
)

func retrievalPayload(e Endpoint, r Request) (string, object, error) {
	if len(r.Inputs) == 0 {
		return "", nil, unsupported()
	}
	p := object{"model": e.Model}
	if Kind(e.Protocol) == Rerank {
		if r.Query == "" {
			return "", nil, unsupported()
		}
		p["query"] = r.Query
		p["documents"] = r.Inputs
		switch e.Protocol {
		case "dashscope-rerank":
			return "/services/rerank/text-rerank/text-rerank", object{"model": e.Model, "input": object{"query": r.Query, "documents": r.Inputs}, "parameters": object{"return_documents": false}}, nil
		case "nim-rerank":
			var passages []object
			for _, text := range r.Inputs {
				passages = append(passages, object{"text": text})
			}
			path := "/ranking"
			if e.Provider == "nvidia" {
				path = "/reranking"
			}
			return path, object{"model": e.Model, "query": object{"text": r.Query}, "passages": passages}, nil
		case "voyage-rerank":
			p["top_k"] = len(r.Inputs)
		default:
			p["top_n"] = len(r.Inputs)
		}
		return "/rerank", p, nil
	}
	switch e.Protocol {
	case "gemini-embedding":
		var requests []object
		for _, text := range r.Inputs {
			requests = append(requests, object{"model": "models/" + e.Model, "content": object{"parts": []object{{"text": text}}}})
		}
		return "/models/" + url.PathEscape(e.Model) + ":batchEmbedContents", object{"requests": requests}, nil
	case "dashscope-embedding":
		p["input"] = object{"texts": r.Inputs}
		return "/services/embeddings/text-embedding/text-embedding", p, nil
	case "dashscope-multimodal", "ark-embedding":
		var items []object
		for _, s := range r.Inputs {
			item := object{"text": s}
			if strings.HasPrefix(s, "data:image/") {
				item = object{"image": s}
			}
			if e.Protocol == "ark-embedding" {
				if item["image"] != nil {
					item = object{"type": "image_url", "image_url": object{"url": s}}
				} else {
					item["type"] = "text"
				}
			}
			items = append(items, item)
		}
		if e.Protocol == "ark-embedding" {
			if len(items) != 1 {
				return "", nil, unsupported()
			}
			p["input"] = items
			return "/embeddings/multimodal", p, nil
		}
		p["input"] = object{"contents": items}
		return "/services/embeddings/multimodal-embedding/multimodal-embedding", p, nil
	case "cohere-embedding":
		p["texts"] = r.Inputs
		p["input_type"] = "search_document"
		if r.QueryEmbedding {
			p["input_type"] = "search_query"
		}
		p["embedding_types"] = []string{"float"}
		return "/embed", p, nil
	default:
		p["input"] = r.Inputs
		if e.Protocol == "voyage-embedding" {
			p["input_type"] = "document"
			if r.QueryEmbedding {
				p["input_type"] = "query"
			}
		}
		return "/embeddings", p, nil
	}
}

func parseRetrieval(v object, r Request) (Result, error) {
	result := Result{Tokens: usage(v)}
	// Text embeddings and rerank expose only input tokens on some platforms.
	if result.Input == nil && result.Output == nil {
		result.Input = count(obj(v["usage"]), "total_tokens")
	}
	if v["error"] != nil {
		return result, invalid()
	}
	if output := obj(v["output"]); output != nil {
		v = output
	}
	ranks := arr(v["results"])
	if ranks == nil {
		ranks = arr(v["rankings"])
	}
	if ranks == nil && obj(first(v["data"]))["relevance_score"] != nil {
		ranks = arr(v["data"])
	}
	if ranks != nil {
		if len(ranks) == 0 {
			return result, invalid()
		}
		seen := map[int64]bool{}
		for _, x := range ranks {
			m := obj(x)
			i := count(m, "index")
			score, ok := m["relevance_score"].(float64)
			if !ok {
				score, ok = m["logit"].(float64)
			}
			if !ok || i == nil || *i >= int64(len(r.Inputs)) || seen[*i] {
				return result, invalid()
			}
			seen[*i] = true
			result.Ranks = append(result.Ranks, Rank{int(*i), score})
		}
		return result, nil
	}
	entries := arr(v["data"])
	if entries == nil {
		entries = arr(v["embeddings"])
	}
	if entries == nil {
		entries = arr(obj(v["embeddings"])["float"])
	}
	if item := obj(v["data"]); item != nil {
		entries = []any{item}
	}
	if len(entries) != len(r.Inputs) {
		return result, invalid()
	}
	result.Vectors = make([][]float64, len(entries))
	size := 0
	for i, x := range entries {
		m := obj(x)
		if idx := count(m, "index", "text_index", "content_index"); idx != nil {
			i = int(*idx)
		} else if m["index"] != nil || m["text_index"] != nil || m["content_index"] != nil {
			return result, invalid()
		}
		if i >= len(entries) || result.Vectors[i] != nil {
			return result, invalid()
		}
		vector := arr(x)
		if vector == nil {
			vector = arr(m["embedding"])
		}
		if vector == nil {
			vector = arr(m["values"])
		}
		if len(vector) == 0 || (size > 0 && size != len(vector)) {
			return result, invalid()
		}
		size = len(vector)
		for _, value := range vector {
			n, ok := value.(float64)
			if !ok {
				return result, invalid()
			}
			result.Vectors[i] = append(result.Vectors[i], n)
		}
	}
	return result, nil
}
