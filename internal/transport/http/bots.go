package httpapi

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"orbis.local/orbis/internal/bot"
	"orbis.local/orbis/internal/platform/fault"
)

func (h *handler) botRoutes(scope *gin.RouterGroup) {
	scope.GET("/bot-operations/:bot_operation_id", privatePublicHeaders, h.botOperation)
	personal := scope.Group("/bots", privatePublicHeaders)
	personal.GET("", h.botProfiles)
	personal.POST("", h.saveBot)
	personal.GET("/:bot_id", h.getBot)
	personal.PUT("/:bot_id", h.saveBot)
	personal.PATCH("/:bot_id", h.changeBotState)
	tasks := personal.Group("/:bot_id/tasks")
	tasks.GET("", h.botTasks)
	tasks.POST("", h.startBotDraft)
	tasks.GET("/:task_id", h.botBrief)
	tasks.GET("/:task_id/context", h.botTaskContext)
	tasks.POST("/:task_id/runs", h.generateBotReply)
	tasks.POST("/:task_id/messages", h.saveBotMessage)
	tasks.PUT("/:task_id/messages/:position", h.saveBotMessage)
	tasks.PUT("/:task_id/sources", h.replaceBotSources)
	tasks.PATCH("/:task_id", h.changeBotState)
}

func personalScope(c *gin.Context) bot.Scope {
	return bot.Scope{WorkspaceID: c.Param("workspace_id"), ActorID: actor(c).UserID}
}

func (h *handler) botOperation(c *gin.Context) {
	receipt, err := h.deps.Bots.Receipt(c.Request.Context(), personalScope(c), c.Param("bot_operation_id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, receipt)
}

func (h *handler) botProfiles(c *gin.Context) {
	page, err := pageQuery(c)
	if err != nil {
		h.fail(c, err)
		return
	}
	archived, err := archivedQuery(c)
	if err != nil {
		h.fail(c, err)
		return
	}
	items, count, err := h.deps.Bots.Profiles(c.Request.Context(), personalScope(c), archived, page)
	if err != nil {
		h.fail(c, err)
		return
	}
	listResponse(c, items, count, page)
}

func (h *handler) getBot(c *gin.Context) {
	profile, err := h.deps.Bots.Profile(c.Request.Context(), personalScope(c), c.Param("bot_id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, profile)
}

func (h *handler) botTasks(c *gin.Context) {
	page, err := pageQuery(c)
	if err != nil {
		h.fail(c, err)
		return
	}
	items, count, err := h.deps.Bots.Tasks(c.Request.Context(), personalScope(c), c.Param("bot_id"), page)
	if err != nil {
		h.fail(c, err)
		return
	}
	listResponse(c, items, count, page)
}

func (h *handler) botBrief(c *gin.Context) {
	brief, err := h.deps.Bots.Brief(c.Request.Context(), personalScope(c), c.Param("bot_id"), c.Param("task_id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, brief)
}

func (h *handler) botTaskContext(c *gin.Context) {
	version, err := integerQuery(c, "version", 0)
	if err != nil {
		h.fail(c, err)
		return
	}
	value, err := h.deps.Bots.Prepare(c.Request.Context(), personalScope(c), c.Param("bot_id"), c.Param("task_id"), version)
	if err != nil {
		h.fail(c, err)
		return
	}
	success(c, http.StatusOK, value)
}

func (h *handler) applyBotChange(c *gin.Context, input bot.Change) {
	input.BotID = c.Param("bot_id")
	input.TaskID = c.Param("task_id")
	receipt, err := h.deps.Bots.Apply(c.Request.Context(), personalScope(c), input)
	if err != nil {
		h.fail(c, err)
		return
	}
	status := http.StatusOK
	if input.Action == bot.Create || input.Action == bot.StartDraft {
		status = http.StatusCreated
	}
	if input.Action == bot.QueueReply {
		status = http.StatusAccepted
	}
	success(c, status, receipt)
}

func (h *handler) saveBot(c *gin.Context) {
	var input struct {
		OperationID     string          `json:"operation_id"`
		ExpectedVersion optional[int64] `json:"expected_version"`
		Name            string          `json:"name"`
		Avatar          string          `json:"avatar"`
		Role            *string         `json:"role"`
		Instructions    *string         `json:"instructions"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	if input.Role == nil || input.Instructions == nil {
		h.fail(c, fault.Field("body", "请提供职责和长期要求，无内容时传空字符串"))
		return
	}
	change := bot.Change{Action: bot.Create, OperationID: input.OperationID, Name: input.Name, Avatar: input.Avatar, Role: *input.Role, Instructions: *input.Instructions}
	if c.Param("bot_id") != "" {
		if input.ExpectedVersion.Value == nil {
			h.fail(c, fault.Field("body.expected_version", "请指定当前版本"))
			return
		}
		change.Action = bot.Edit
		change.ExpectedVersion = *input.ExpectedVersion.Value
	} else if input.ExpectedVersion.Present {
		h.fail(c, fault.Field("body.expected_version", "创建 Bot 无需指定版本"))
		return
	}
	h.applyBotChange(c, change)
}

func (h *handler) changeBotState(c *gin.Context) {
	var input struct {
		OperationID     string     `json:"operation_id"`
		ExpectedVersion int64      `json:"expected_version"`
		Action          bot.Action `json:"action"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	switch input.Action {
	case bot.Cancel, bot.Reopen:
		if c.Param("task_id") == "" {
			h.fail(c, fault.Field("body.action", "无效的 Bot 操作"))
			return
		}
	case bot.MakePrimary, bot.Archive, bot.Restore:
		if c.Param("task_id") != "" {
			h.fail(c, fault.Field("body.action", "无效的任务操作"))
			return
		}
	default:
		h.fail(c, fault.Field("body.action", "未知操作"))
		return
	}
	h.applyBotChange(c, bot.Change{Action: input.Action, OperationID: input.OperationID, ExpectedVersion: input.ExpectedVersion})
}

func (h *handler) startBotDraft(c *gin.Context) {
	var input struct {
		OperationID string   `json:"operation_id"`
		BotVersion  int64    `json:"bot_version"`
		Body        string   `json:"body"`
		DocumentIDs []string `json:"document_ids"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	if input.DocumentIDs == nil {
		h.fail(c, fault.Field("body.document_ids", "请提供文档列表，无文档时传空数组"))
		return
	}
	h.applyBotChange(c, bot.Change{Action: bot.StartDraft, OperationID: input.OperationID, BotVersion: input.BotVersion, Body: input.Body, DocumentIDs: input.DocumentIDs})
}

func (h *handler) generateBotReply(c *gin.Context) {
	var input struct {
		OperationID     string `json:"operation_id"`
		ExpectedVersion int64  `json:"expected_version"`
		ModelID         string `json:"model_id"`
		ModelRevision   string `json:"model_revision"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	h.applyBotChange(c, bot.Change{Action: bot.QueueReply, OperationID: input.OperationID, ExpectedVersion: input.ExpectedVersion, ModelID: input.ModelID, ModelRevision: input.ModelRevision})
}

func (h *handler) saveBotMessage(c *gin.Context) {
	var input struct {
		OperationID     string `json:"operation_id"`
		ExpectedVersion int64  `json:"expected_version"`
		Body            string `json:"body"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	change := bot.Change{Action: bot.AddMessage, OperationID: input.OperationID, ExpectedVersion: input.ExpectedVersion, Body: input.Body}
	if raw := c.Param("position"); raw != "" {
		index, err := strconv.Atoi(raw)
		if err != nil || strconv.Itoa(index) != raw {
			h.fail(c, fault.Field("path.position", "消息位置无效"))
			return
		}
		change.Action, change.Position = bot.EditMessage, index
	}
	h.applyBotChange(c, change)
}

func (h *handler) replaceBotSources(c *gin.Context) {
	var input struct {
		OperationID     string   `json:"operation_id"`
		ExpectedVersion int64    `json:"expected_version"`
		DocumentIDs     []string `json:"document_ids"`
	}
	if err := decode(c, &input); err != nil {
		h.fail(c, err)
		return
	}
	if input.DocumentIDs == nil {
		h.fail(c, fault.Field("body.document_ids", "请提供文档列表，清空时传空数组"))
		return
	}
	h.applyBotChange(c, bot.Change{Action: bot.ChangeSources, OperationID: input.OperationID, ExpectedVersion: input.ExpectedVersion, DocumentIDs: input.DocumentIDs})
}
