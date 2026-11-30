package httpapi

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"orbis.local/orbis/internal/platform/fault"
)

func (h *handler) versionRevisions(c *gin.Context) {
	limit, _, err := versionPageQuery(c)
	if err != nil {
		h.fail(c, err)
		return
	}
	before, err := integerQuery(c, "before_revision", 0)
	if err != nil {
		h.fail(c, err)
		return
	}
	from, err := singleQuery(c, "from_id", "")
	if err != nil {
		h.fail(c, err)
		return
	}
	result, err := h.deps.Documents.VersionRevisions(c.Request.Context(), directoryScope(c), c.Param("version_id"), from, before, limit)
	if err != nil {
		h.fail(c, err)
		return
	}
	rows := make([]revisionDTO, 0, len(result.Items))
	for _, item := range result.Items {
		rows = append(rows, revisionResponse(item))
	}
	success(c, http.StatusOK, gin.H{"items": rows, "total": result.Total, "after_revision": result.AfterRevision, "through_revision": result.ThroughRevision, "next_before": result.NextBefore})
}

func (h *handler) compareRevision(c *gin.Context) {
	revision, err := strconv.ParseInt(c.Param("revision"), 10, 64)
	if err != nil {
		h.fail(c, fault.Field("revision", "修订号无效"))
		return
	}
	limit, _, err := versionPageQuery(c)
	if err != nil {
		h.fail(c, err)
		return
	}
	after, err := singleQuery(c, "after_block_id", "")
	if err != nil {
		h.fail(c, err)
		return
	}
	result, err := h.deps.Documents.CompareRevision(c.Request.Context(), directoryScope(c), revision, after, limit)
	if err != nil {
		h.fail(c, err)
		return
	}
	var next *string
	if result.HasMore {
		value := result.Items[len(result.Items)-1].BlockID
		next = &value
	}
	success(c, http.StatusOK, gin.H{"before_title": result.Before.Title, "after_title": result.After.Title, "items": result.Items, "next_after": next})
}
