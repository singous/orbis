package protocol

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"orbis.local/orbis/internal/platform/fault"
)

func (c *httpClient) transcribe(ctx context.Context, e Endpoint, a *Audio) (Result, error) {
	if a == nil || a.Content == nil || !validFormat(a.Format) {
		return Result{}, unsupported()
	}
	const maxAudio = 32 << 20
	data, err := io.ReadAll(io.LimitReader(a.Content, maxAudio+1))
	if err != nil || len(data) == 0 {
		return Result{}, fault.Field("audio", "无法读取音频")
	}
	if len(data) > maxAudio {
		return Result{}, fault.New(fault.TooLarge, "MODEL_AUDIO_SIZE", "音频文件超过 32 MiB")
	}
	var body bytes.Buffer
	h := make(http.Header)
	path := "/audio/transcriptions"
	switch e.Protocol {
	case "qwen-asr":
		path = "/services/aigc/multimodal-generation/generation"
		audio := "data:audio/" + a.Format + ";base64," + base64.StdEncoding.EncodeToString(data)
		err = json.NewEncoder(&body).Encode(object{"model": e.Model, "input": object{"messages": []object{{"role": "user", "content": []object{{"audio": audio}}}}}})
	case "doubao-asr":
		path = "/auc/bigmodel/recognize/flash"
		h.Set("X-Api-Resource-Id", e.Model)
		h.Set("X-Api-Request-Id", uuid.NewString())
		h.Set("X-Api-Sequence", "-1")
		err = json.NewEncoder(&body).Encode(object{"user": object{"uid": "orbis"}, "audio": object{"data": data}, "request": object{"model_name": "bigmodel"}})
	default:
		w := multipart.NewWriter(&body)
		h.Set("Content-Type", w.FormDataContentType())
		if err = w.WriteField("model", e.Model); err != nil {
			return Result{}, err
		}
		f, err2 := w.CreateFormFile("file", "audio."+a.Format)
		if err2 != nil {
			return Result{}, err2
		}
		if _, err = f.Write(data); err != nil {
			return Result{}, err
		}
		err = w.Close()
	}
	if err != nil {
		return Result{}, err
	}
	resp, err := c.send(ctx, e, path, &body, h)
	if err != nil {
		return Result{}, err
	}
	defer resp.Body.Close()
	if code := resp.Header.Get("X-Api-Status-Code"); code != "" && code != "20000000" {
		return Result{}, fault.New(fault.Unavailable, "MODEL_AUDIO", "语音服务未完成转写")
	}
	var v object
	if err = readJSON(resp.Body, &v); err != nil {
		return Result{}, err
	}
	result := Result{Tokens: usage(v), AudioMS: a.DurationMS}
	switch e.Protocol {
	case "qwen-asr":
		parsed, err := parseChat(v)
		if err != nil {
			return result, err
		}
		result.Text = parsed.Text
	case "doubao-asr":
		result.Text = str(obj(v["result"])["text"])
		if d := count(obj(v["audio_info"]), "duration"); d != nil {
			result.AudioMS = d
		}
	default:
		result.Text = str(v["text"])
	}
	if seconds, ok := v["duration"].(float64); ok && seconds >= 0 && seconds < 86400 {
		ms := int64(seconds * 1000)
		result.AudioMS = &ms
	}
	if strings.TrimSpace(result.Text) == "" || v["error"] != nil {
		return result, invalid()
	}
	return result, nil
}

func validFormat(s string) bool {
	switch s {
	case "mp3", "wav", "ogg", "webm", "flac", "m4a", "mp4", "mpeg", "mpga", "aac", "opus":
		return true
	}
	return false
}
