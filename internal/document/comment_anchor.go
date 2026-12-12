package document

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"orbis.local/orbis/internal/platform/fault"
)

const (
	MaxCommentAnchorParts = 32
	MaxCommentQuoteLength = 4000
)

// Each part quotes one persisted block or table cell. Start counts Unicode
// code points in the unformatted text, including line breaks.
type CommentAnchor struct {
	Parts []CommentAnchorPart `json:"parts"`
}

type CommentAnchorPart struct {
	SourceHash string       `json:"source_hash,omitempty"`
	BlockID    string       `json:"block_id"`
	Start      int          `json:"start"`
	Quote      string       `json:"quote"`
	Cell       *CommentCell `json:"cell,omitempty"`
}

type CommentCell struct {
	Row    int `json:"row"`
	Column int `json:"column"`
}

func (a *CommentAnchor) validate() error {
	if len(a.Parts) == 0 || len(a.Parts) > MaxCommentAnchorParts {
		return fault.Field("body.anchor.parts", "请选择 1 至 32 段正文")
	}
	length := 0
	hasText := false
	for _, part := range a.Parts {
		id, err := uuid.Parse(part.BlockID)
		if err != nil || id == uuid.Nil || id.String() != part.BlockID {
			return fault.Field("body.anchor.parts.block_id", "正文块 ID 必须是标准 UUID")
		}
		if part.Start < 0 || (part.Cell != nil && (part.Cell.Row < 0 || part.Cell.Column < 0)) {
			return fault.Field("body.anchor.parts", "选区位置不能为负数")
		}
		if part.Quote == "" || strings.ContainsRune(part.Quote, 0) {
			return fault.Field("body.anchor.parts.quote", "引用文字不能为空或包含空字符")
		}
		length += utf8.RuneCountInString(part.Quote)
		hasText = hasText || strings.TrimSpace(part.Quote) != ""
	}
	if !hasText || length > MaxCommentQuoteLength {
		return fault.Field("body.anchor.parts.quote", "请选择不超过 4000 个字符的正文")
	}
	return nil
}

// Bind verifies the selection against committed text and pins repeated quotes
// to their original source. A client-provided hash never enters storage unchecked.
func (part *CommentAnchorPart) Bind(payload Payload) bool {
	runs := payload.Content
	if cell := part.Cell; cell != nil {
		if payload.Table == nil || cell.Row < 0 || cell.Row >= len(payload.Table.Rows) {
			return false
		}
		row := payload.Table.Rows[cell.Row]
		if cell.Column < 0 || cell.Column >= len(row) {
			return false
		}
		runs = row[cell.Column].Content
	}
	var text strings.Builder
	for _, run := range runs {
		text.WriteString(run.Text)
	}
	source := text.String()
	rest := source
	for offset := 0; offset < part.Start; offset++ {
		_, size := utf8.DecodeRuneInString(rest)
		if size == 0 {
			return false
		}
		rest = rest[size:]
	}
	if !strings.HasPrefix(rest, part.Quote) {
		return false
	}
	repeated := strings.Index(source, part.Quote) != strings.LastIndex(source, part.Quote)
	if !repeated && part.SourceHash == "" {
		return true
	}
	digest := sha256.Sum256([]byte(source))
	if part.SourceHash != hex.EncodeToString(digest[:]) {
		return false
	}
	if !repeated {
		// A unique quote can follow edits before it without keeping a fingerprint.
		part.SourceHash = ""
	}
	return true
}
