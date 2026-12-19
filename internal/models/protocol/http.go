package protocol

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"orbis.local/orbis/internal/platform/fault"
)

var special = []netip.Prefix{}

func init() {
	for _, s := range strings.Fields("0.0.0.0/8 100.64.0.0/10 192.0.0.0/24 192.0.2.0/24 192.88.99.0/24 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 240.0.0.0/4 2001::/23 2001:db8::/32 2002::/16 3fff::/20 168.63.129.16/32") {
		special = append(special, netip.MustParsePrefix(s))
	}
}

func public(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.Zone() != "" {
		return false
	}
	if ip.Is6() && ip.As16()[0]&0xe0 != 0x20 {
		return false
	}
	for _, p := range special {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

func resolve(ctx context.Context, host string) ([]netip.Addr, error) {
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return nil, fault.New(fault.Validation, "MODEL_DNS", "无法解析模型服务地址")
	}
	for _, ip := range ips {
		if !public(ip) {
			return nil, fault.New(fault.Validation, "MODEL_NETWORK", "仅可连接公网模型服务")
		}
	}
	return ips, nil
}

// ValidateURL rejects ambiguous bases and paths carrying credentials. Dial performs its own resolution.
func ValidateURL(ctx context.Context, base string) error {
	u, err := url.Parse(base)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || strings.ContainsAny(base, "?#%\\") || strings.Contains(base, "..") || len(base) > 2048 {
		return fault.New(fault.Validation, "MODEL_URL", "请填写完整的公网 HTTPS 地址，不含凭据、查询参数和片段")
	}
	if strings.HasSuffix(u.Host, ":") {
		return fault.Field("base_url", "请指定有效端口")
	}
	if u.Port() != "" {
		port, err := strconv.Atoi(u.Port())
		if err != nil || port < 1 || port > 65535 {
			return fault.Field("base_url", "请指定有效端口")
		}
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") || (!strings.Contains(host, ".") && !strings.Contains(host, ":")) {
		return fault.New(fault.Validation, "MODEL_NETWORK", "仅可连接公网模型服务")
	}
	_, err = resolve(ctx, host)
	return err
}

func dialPublic(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	ips, err := resolve(ctx, host)
	if err != nil {
		return nil, err
	}
	d := net.Dialer{Timeout: 5 * time.Second}
	for _, ip := range ips {
		var c net.Conn
		c, err = d.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return c, nil
		}
	}
	return nil, err
}

type httpClient struct{ http *http.Client }

func NewClient() Client {
	tr := &http.Transport{
		DialContext: dialPublic, MaxConnsPerHost: 16, MaxIdleConns: 64,
		IdleConnTimeout: time.Minute, TLSHandshakeTimeout: 8 * time.Second,
		ResponseHeaderTimeout: 2 * time.Minute, MaxResponseHeaderBytes: 64 << 10,
	}
	return &httpClient{&http.Client{Transport: tr, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Timeout: 5 * time.Minute}}
}

type object = map[string]any

const maxResponse = 16 << 20

func invalid() error {
	return fault.New(fault.Unavailable, "MODEL_RESPONSE", "模型服务返回格式不符合所选协议")
}

func unsupported() error {
	return fault.New(fault.Validation, "MODEL_UNSUPPORTED", "该协议不支持当前操作")
}

func (c *httpClient) send(ctx context.Context, e Endpoint, path string, body io.Reader, headers http.Header) (*http.Response, error) {
	if e.Key == "" {
		return nil, fault.New(fault.Unavailable, "MODEL_CREDENTIAL", "连接缺少密钥")
	}
	method := "POST"
	if body == nil {
		method = "GET"
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(e.BaseURL, "/")+path, body)
	if err != nil || req.URL.Scheme != "https" || req.URL.User != nil {
		return nil, fault.Field("base_url", "无效的模型服务地址")
	}
	for k, v := range headers {
		req.Header[k] = v
	}
	if body != nil && req.Header.Get("Content-Type") == "" {
		req.Header.Set("Content-Type", "application/json")
	}
	switch e.Protocol {
	case "anthropic":
		req.Header.Set("x-api-key", e.Key)
		req.Header.Set("anthropic-version", "2023-06-01")
	case "gemini", "gemini-embedding":
		req.Header.Set("x-goog-api-key", e.Key)
	case "doubao-asr":
		req.Header.Set("X-Api-Key", e.Key)
	default:
		if e.Provider == "azure" || e.Provider == "mimo" {
			req.Header.Set("api-key", e.Key)
		} else {
			req.Header.Set("Authorization", "Bearer "+e.Key)
		}
	}
	resp, err := c.http.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var safe *fault.Error
		if errors.As(err, &safe) {
			return nil, safe
		}
		return nil, fault.New(fault.Unavailable, "MODEL_UNREACHABLE", "无法连接模型服务，请检查地址和网络")
	}
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return resp, nil
	}
	resp.Body.Close()
	switch resp.StatusCode {
	case 401, 403:
		return nil, fault.New(fault.Validation, "MODEL_AUTH", "鉴权失败，请检查 API Key 和模型权限")
	case 402:
		return nil, fault.New(fault.Unavailable, "MODEL_BALANCE", "上游账户余额不足")
	case 404, 405:
		return nil, fault.New(fault.Validation, "MODEL_NOT_FOUND", "未找到此接口或模型，请检查地址、协议和模型 ID")
	case 429:
		return nil, fault.New(fault.Unavailable, "MODEL_LIMIT", "上游限流或额度不足")
	case 400, 422:
		return nil, fault.New(fault.Validation, "MODEL_PARAMETERS", "上游拒绝了请求，请检查模型 ID、能力或协议")
	default:
		return nil, fault.New(fault.Unavailable, "MODEL_UPSTREAM", "模型服务异常（HTTP "+strconv.Itoa(resp.StatusCode)+"）")
	}
}

func readJSON(body io.Reader, out any) error {
	b, err := io.ReadAll(io.LimitReader(body, maxResponse+1))
	if err != nil || len(b) > maxResponse || json.Unmarshal(b, out) != nil {
		return invalid()
	}
	return nil
}

func (c *httpClient) Invoke(ctx context.Context, e Endpoint, r Request) (Result, error) {
	var path string
	var payload object
	h := make(http.Header)
	var err error
	switch Kind(e.Protocol) {
	case ASR:
		return c.transcribe(ctx, e, r.Audio)
	case Chat:
		path, payload, err = chatPayload(e, r, h)
	case Embedding, Rerank:
		path, payload, err = retrievalPayload(e, r)
	default:
		return Result{}, unsupported()
	}
	if err != nil {
		return Result{}, err
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return Result{}, fault.Field("model", "请求参数无效")
	}
	resp, err := c.send(ctx, e, path, bytes.NewReader(b), h)
	if err != nil {
		return Result{}, err
	}
	defer resp.Body.Close()
	if r.OnChunk != nil {
		return readStream(resp.Body, r.OnChunk)
	}
	var v object
	if err = readJSON(resp.Body, &v); err != nil {
		return Result{}, err
	}
	if Kind(e.Protocol) == Chat {
		return parseChat(v)
	}
	return parseRetrieval(v, r)
}
