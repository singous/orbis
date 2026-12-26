package httpapi

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"orbis.local/orbis/internal/models"
	"orbis.local/orbis/internal/models/catalog"
	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

func (h *handler) registerModels(g *gin.RouterGroup) {
	g.GET("/model-providers", h.modelProviders)
	g.GET("/models", h.modelInventory)
	g.POST("/model-connections", h.writeConnection)
	g.PUT("/model-connections/:connection_id", h.writeConnection)
	g.DELETE("/model-connections/:connection_id", h.removeModelResource)
	g.POST("/model-connections/:connection_id/test", h.testConnection)
	g.POST("/model-connections/:connection_id/discover", h.discoverModels)
	g.POST("/models", h.writeModels)
	g.POST("/models/batch", h.writeModels)
	g.PUT("/models/:model_id", h.writeModels)
	g.DELETE("/models/:model_id", h.removeModelResource)
	g.POST("/models/:model_id/test", h.testModel)
	g.POST("/models/:model_id/detect", h.detectModel)
	g.GET("/model-checks/:check_id", h.modelCheck)
	g.DELETE("/model-checks/:check_id", h.modelCheck)
	g.PUT("/model-defaults", h.modelDefault)
	g.GET("/model-usage", h.modelUsage)
}

func modelScope(c *gin.Context) models.Scope {
	return models.Scope{WorkspaceID: c.Param("workspace_id"), ActorID: actor(c).UserID}
}

func (h *handler) modelProviders(c *gin.Context) {
	a := modelScope(c)
	if err := h.deps.Workspaces.Require(c.Request.Context(), a.ActorID, a.WorkspaceID, workspace.Read); err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"providers": catalog.Providers, "protocols": protocol.Formats, "catalog": catalog.Entries})
}

func (h *handler) modelInventory(c *gin.Context) {
	inv, err := h.deps.Models.Inventory(c.Request.Context(), modelScope(c))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, inv)
}

func (h *handler) writeConnection(c *gin.Context) {
	var in models.ConnectionInput
	if err := decode(c, &in); err != nil {
		h.fail(c, err)
		return
	}
	id, err := h.deps.Models.SaveConnection(c.Request.Context(), modelScope(c), c.Param("connection_id"), in)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"id": id})
}

func (h *handler) removeModelResource(c *gin.Context) {
	v, err := integerQuery(c, "expected_version", 0)
	if err != nil {
		h.fail(c, err)
		return
	}
	resource, id := "model", c.Param("model_id")
	if id == "" {
		resource, id = "connection", c.Param("connection_id")
	}
	if err = h.deps.Models.Remove(c.Request.Context(), modelScope(c), resource, id, v); err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"id": id})
}

func (h *handler) writeModels(c *gin.Context) {
	var in struct {
		Items []models.ModelInput `json:"items"`
	}
	if c.FullPath() == "/api/v1/workspaces/:workspace_id/models/batch" {
		if err := decode(c, &in); err != nil {
			h.fail(c, err)
			return
		}
	} else {
		var item models.ModelInput
		if err := decode(c, &item); err != nil {
			h.fail(c, err)
			return
		}
		in.Items = []models.ModelInput{item}
	}
	ids, err := h.deps.Models.SaveModels(c.Request.Context(), modelScope(c), c.Param("model_id"), in.Items)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"ids": ids})
}

func (h *handler) modelDefault(c *gin.Context) {
	var in models.DefaultInput
	if err := decode(c, &in); err != nil {
		h.fail(c, err)
		return
	}
	if err := h.deps.Models.SetDefault(c.Request.Context(), modelScope(c), in); err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"kind": in.Kind, "model_id": in.ID})
}

func (h *handler) discoverModels(c *gin.Context) {
	ids, err := h.deps.Models.Discover(c.Request.Context(), modelScope(c), c.Param("connection_id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"items": ids})
}

func (h *handler) testConnection(c *gin.Context) {
	start := time.Now()
	_, err := h.deps.Models.Discover(c.Request.Context(), modelScope(c), c.Param("connection_id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, models.ProbeResult{DurationMS: time.Since(start).Milliseconds()})
}
func (h *handler) testModel(c *gin.Context)   { h.probe(c, false) }
func (h *handler) detectModel(c *gin.Context) { h.probe(c, true) }

func (h *handler) probe(c *gin.Context, detect bool) {
	var in struct {
		OperationID string `json:"operation_id"`
		Feature     string `json:"feature"`
	}
	if err := decode(c, &in); err != nil {
		h.fail(c, err)
		return
	}
	if detect != (in.Feature != "") {
		h.fail(c, fault.Field("feature", "请检查检测类型"))
		return
	}
	job, err := h.deps.Models.SubmitCheck(c.Request.Context(), modelScope(c), c.Param("model_id"), in.Feature, in.OperationID)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusAccepted, job)
}
func (h *handler) modelCheck(c *gin.Context) {
	job, err := h.deps.Models.CheckStatus(c.Request.Context(), modelScope(c), c.Param("check_id"), c.Request.Method == http.MethodDelete)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, job)
}

func (h *handler) modelUsage(c *gin.Context) {
	from, err := integerQuery(c, "from_ms", 0)
	if err != nil {
		h.fail(c, err)
		return
	}
	until, err := integerQuery(c, "until_ms", 0)
	if err != nil {
		h.fail(c, err)
		return
	}
	rows, err := h.deps.Models.Usage(c.Request.Context(), modelScope(c), models.Filter{From: from, Until: until, ActorID: c.Query("actor_id"), ConnectionID: c.Query("connection_id"), ModelID: c.Query("model_id"), Source: c.Query("source")})
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, gin.H{"items": rows})
}
