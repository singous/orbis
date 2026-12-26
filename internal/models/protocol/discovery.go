package protocol

import (
	"context"
	"net/url"
	"sort"
	"strconv"
	"strings"

	"orbis.local/orbis/internal/platform/fault"
)

type item struct{ ID, Name, Model string }

type listing struct {
	Data   []item `json:"data"`
	Models []item `json:"models"`
	Output struct {
		Models []item
		Total  int
	} `json:"output"`
	PageToken string `json:"nextPageToken"`
	NextToken string `json:"next_page_token"`
	HasMore   bool   `json:"has_more"`
	LastID    string `json:"last_id"`
}

// Follow opaque cursors on the configured origin only. Never trust absolute URLs from a vendor.
func (c *httpClient) Discover(ctx context.Context, e Endpoint) ([]string, error) {
	if e.Provider == "cohere" && e.BaseURL == "https://api.cohere.com/v2" {
		e.BaseURL = "https://api.cohere.com/v1"
	}
	ids := []string{}
	seen := map[string]bool{}
	paths := map[string]bool{}
	path := "/models"
	if strings.HasPrefix(e.Protocol, "gemini") {
		path += "?pageSize=1000"
	}
	received := 0
	for page := 1; page <= 40; page++ {
		if paths[path] {
			return nil, invalid()
		}
		paths[path] = true
		resp, err := c.send(ctx, e, path, nil, nil)
		if err != nil {
			return nil, err
		}
		var r listing
		err = readJSON(resp.Body, &r)
		resp.Body.Close()
		if err != nil {
			return nil, err
		}
		if r.Models == nil && r.Data == nil && r.Output.Models == nil {
			return nil, fault.New(fault.Validation, "MODEL_DISCOVERY", "上游未返回可识别的模型列表，可手动添加模型 ID")
		}
		items := append(append(r.Data, r.Models...), r.Output.Models...)
		received += len(items)
		for _, v := range items {
			id := v.ID
			if id == "" {
				id = v.Model
			}
			if id == "" {
				id = strings.TrimPrefix(v.Name, "models/")
			}
			if id != "" && len(id) <= 256 && !seen[id] && id != e.Key && (len(e.Key) < 8 || !strings.Contains(id, e.Key)) {
				ids = append(ids, id)
				seen[id] = true
			}
		}
		switch {
		case r.Output.Total > received && len(items) > 0:
			path = "/models?page_no=" + strconv.Itoa(page+1)
		case r.HasMore && r.LastID != "":
			path = "/models?after_id=" + url.QueryEscape(r.LastID)
		case r.PageToken != "":
			path = "/models?pageSize=1000&pageToken=" + url.QueryEscape(r.PageToken)
		case r.NextToken != "":
			path = "/models?page_token=" + url.QueryEscape(r.NextToken)
		default:
			sort.Strings(ids)
			return ids, nil
		}
	}
	return nil, fault.New(fault.Validation, "MODEL_LIST_LIMIT", "上游模型列表过长，请手动添加模型")
}
