package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"orbis.local/orbis/internal/collaborator"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

func collaboratorScope(c *gin.Context) collaborator.Scope {
	return collaborator.Scope{ActorID: actor(c).UserID, WorkspaceID: c.Param("workspace_id"), DocumentID: c.Param("document_id")}
}

func (h *handler) documentAccessScope() gin.HandlerFunc {
	return func(c *gin.Context) {
		permission := workspace.Read
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			permission = workspace.Edit
		}
		ctx := workspace.WithDocumentAccess(c.Request.Context(), c.Param("document_id"), permission)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}
func (h *handler) documentCollaborators(c *gin.Context) {
	if h.deps.Collaborators == nil {
		h.fail(c, fault.Missing())
		return
	}
	result, err := h.deps.Collaborators.Manage(c.Request.Context(), collaboratorScope(c))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, result)
}
func (h *handler) collaboratorUsers(c *gin.Context) {
	query, err := singleQuery(c, "q", "")
	if err != nil {
		h.fail(c, err)
		return
	}
	result, err := h.deps.Collaborators.Users(c.Request.Context(), collaboratorScope(c), query)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"items": result})
}
func (h *handler) addCollaborator(c *gin.Context) {
	var input struct {
		Role string `json:"role"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	if err := h.deps.Collaborators.Add(c.Request.Context(), collaboratorScope(c), c.Param("user_id"), input.Role); err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"added": true})
}
func (h *handler) removeCollaborator(c *gin.Context) {
	if err := h.deps.Collaborators.Remove(c.Request.Context(), collaboratorScope(c), c.Param("user_id")); err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"removed": true})
}
func (h *handler) saveInvitationLink(c *gin.Context) {
	var input collaborator.LinkChange
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	result, err := h.deps.Collaborators.SaveLink(c.Request.Context(), collaboratorScope(c), input)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, result)
}
func (h *handler) joinDocument(c *gin.Context) {
	if h.deps.Collaborators == nil {
		h.fail(c, fault.Missing())
		return
	}
	result, err := h.deps.Collaborators.Join(c.Request.Context(), actor(c).UserID, c.Param("token"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, result)
}
func (h *handler) decideDocumentRequest(c *gin.Context) {
	var input struct {
		Version int64 `json:"expected_version"`
		Approve *bool `json:"approve"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	if input.Approve == nil {
		h.fail(c, fault.Field("body.approve", "请选择同意或拒绝"))
		return
	}
	if err := h.deps.Collaborators.Decide(c.Request.Context(), collaboratorScope(c), c.Param("user_id"), input.Version, *input.Approve); err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"decided": true})
}
func (h *handler) collaboratingDocument(c *gin.Context) {
	if h.deps.Collaborators == nil {
		h.fail(c, fault.Missing())
		return
	}
	result, err := h.deps.Collaborators.Access(c.Request.Context(), actor(c).UserID, c.Param("document_id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, result)
}
func (h *handler) collaboratingDocuments(c *gin.Context) {
	if h.deps.Collaborators == nil {
		h.fail(c, fault.Missing())
		return
	}
	result, err := h.deps.Collaborators.Shared(c.Request.Context(), actor(c).UserID)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"items": result})
}

func (h *handler) documentAssetContent(c *gin.Context) {
	version, err := integerQuery(c, "version", 0)
	if err != nil {
		h.fail(c, err)
		return
	}
	if err := h.deps.Collaborators.Asset(c.Request.Context(), collaboratorScope(c), c.Param("asset_id"), version); err != nil {
		h.fail(c, err)
		return
	}
	h.assetContent(c)
}
