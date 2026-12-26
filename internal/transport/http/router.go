package httpapi

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"orbis.local/orbis/api"
	"orbis.local/orbis/internal/asset"
	"orbis.local/orbis/internal/board"
	"orbis.local/orbis/internal/collaborator"
	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/internal/identity"
	"orbis.local/orbis/internal/integration"
	"orbis.local/orbis/internal/models"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/publishing"
	"orbis.local/orbis/internal/quicknote"
	"orbis.local/orbis/internal/search"
	"orbis.local/orbis/internal/sharing"
	"orbis.local/orbis/internal/sheet"
	"orbis.local/orbis/internal/table"
	"orbis.local/orbis/internal/workspace"
)

type SetupService interface {
	Status(context.Context) (bool, error)
	Initialize(context.Context, string, string, string, string) (identity.User, workspace.Workspace, error)
}

type Dependencies struct {
	Models                *models.Service
	Collaborators         *collaborator.Service
	CollaborationSockets  *CollaborationSockets
	Imports               *integration.Imports
	Versions              *document.Versions
	VersionHistoryEnabled bool
	Library               *integration.Library
	IntegrationTokens     *integration.Tokens
	Preferences           *identity.Preferences
	Sharing               *sharing.Service
	Publishing            *publishing.Service
	PublicBaseURL         string
	Search                *search.Service
	Transfers             *integration.Transfers
	Tables                *table.Service
	Sheets                *sheet.Service
	Assets                *asset.Service
	MaxUploadBytes        int64
	Identity              *identity.Service
	Workspaces            *workspace.Service
	Actions               *workspace.Actions
	Documents             *document.Service
	Catalog               *document.Catalog
	Comments              *document.Comments
	Setup                 SetupService
	Ready                 func(context.Context) error
	Logger                *slog.Logger
	MaxBodyBytes          int64
	RequestTimeout        time.Duration
	Boards                *board.Service
	AgentBoards           *integration.Boards
	QuickNotes            *quicknote.Service
}

type handler struct {
	deps            Dependencies
	publicResponses chan struct{}
}

// New installs the common JSON contract and routes without starting network listeners.
func New(deps Dependencies) (*gin.Engine, error) {
	h := &handler{deps: deps, publicResponses: make(chan struct{}, MaxPublicResponses)}
	r := gin.New()
	r.HandleMethodNotAllowed = true
	r.RedirectTrailingSlash = false
	r.RedirectFixedPath = false
	if err := r.SetTrustedProxies(nil); err != nil {
		return nil, fmt.Errorf("configure trusted proxies: %w", err)
	}
	r.Use(h.requestContext())
	r.NoRoute(func(c *gin.Context) { h.fail(c, fault.Missing()) })
	r.NoMethod(func(c *gin.Context) {
		c.AbortWithStatusJSON(http.StatusMethodNotAllowed, response[any]{
			Code: "METHOD_NOT_ALLOWED", Message: "请求方法不受支持", RequestID: c.GetString(requestIDKey), Data: nil,
		})
	})
	r.GET("/healthz", func(c *gin.Context) { success(c, http.StatusOK, gin.H{"status": "ok"}) })
	r.GET("/readyz", func(c *gin.Context) {
		if err := deps.Ready(c.Request.Context()); err != nil {
			h.fail(c, fault.New(fault.Unavailable, "SERVICE_UNAVAILABLE", "服务暂时不可用"))
			return
		}
		success(c, http.StatusOK, gin.H{"status": "ready"})
	})
	r.GET("/openapi.json", func(c *gin.Context) { c.Data(http.StatusOK, "application/json", api.Contract) })
	v1 := r.Group("/api/v1")
	v1.GET("/workspaces/:workspace_id/documents/:document_id/collaboration/socket", h.pathIDs(), h.documentAccessScope(), h.documentCollaborationSocket)
	v1.GET("/workspaces/:workspace_id/boards/:board_id/sync", h.pathIDs(), h.boardSocket)

	r.GET("/s/:slug", h.publicResponseLimit(true), h.siteWeb)
	r.HEAD("/s/:slug", h.publicResponseLimit(true), h.siteWeb)
	r.GET("/s/:slug/*page_slug", h.publicResponseLimit(true), h.siteWeb)
	r.HEAD("/s/:slug/*page_slug", h.publicResponseLimit(true), h.siteWeb)
	r.GET("/public/sites/:slug/assets/:digest", h.publicSiteAssetDigest)
	r.HEAD("/public/sites/:slug/assets/:digest", h.publicSiteAssetDigest)
	v1.GET("/public/reader.js", h.readerAsset)
	v1.HEAD("/public/reader.js", h.readerAsset)
	v1.GET("/public/reader.css", h.readerAsset)
	v1.HEAD("/public/reader.css", h.readerAsset)

	v1.GET("/public/shares/:token/directory", h.shareDirectory)
	v1.GET("/public/shares/:token/documents/:document_id", h.sharedDocument)
	v1.GET("/public/shares/:token/documents/:document_id/content", h.publicResponseLimit(false), h.sharedContent)
	v1.GET("/public/shares/:token/documents/:document_id/children", h.publicResponseLimit(false), h.sharedChildren)
	v1.GET("/public/shares/:token/documents/:document_id/blocks", h.publicResponseLimit(false), h.sharedBlocks)
	v1.GET("/public/shares/:token/documents/:document_id/blocks/:block_id", h.publicResponseLimit(false), h.sharedBlock)
	v1.GET("/public/shares/:token/documents/:document_id/tables/:table_id/records", h.publicResponseLimit(false), h.sharedTable)
	v1.GET("/public/shares/:token/documents/:document_id/assets/:asset_id", h.sharedAsset)
	v1.HEAD("/public/shares/:token/documents/:document_id/assets/:asset_id", h.sharedAsset)
	v1.GET("/public/sites/:slug/manifest", h.publicSite)
	v1.GET("/public/sites/:slug/search", h.publicSiteSearch)
	v1.GET("/public/sites/:slug/pages/*page_slug", h.publicResponseLimit(false), h.publicSitePage)
	v1.GET("/public/sites/:slug/tables/:table_id/html", h.publicResponseLimit(true), h.publicSiteTableHTML)
	v1.HEAD("/public/sites/:slug/tables/:table_id/html", h.publicResponseLimit(true), h.publicSiteTableHTML)
	v1.GET("/public/sites/:slug/tables/:table_id/records", h.publicResponseLimit(false), h.publicSiteTable)
	v1.GET("/public/sites/:slug/assets/:asset_id", h.publicSiteAsset)
	v1.HEAD("/public/sites/:slug/assets/:asset_id", h.publicSiteAsset)
	v1.POST("/public/forms/:token/fields/:field_id/assets", h.publicResponseLimit(false), h.uploadSheetForm)
	v1.GET("/public/forms/:token", h.publicResponseLimit(false), h.publicSheetForm)
	v1.POST("/public/forms/:token/submissions", h.publicResponseLimit(false), h.submitSheetForm)
	v1.GET("/setup", h.setupStatus)
	v1.POST("/setup", h.setup)
	v1.POST("/auth/login", h.login)
	v1.POST("/auth/refresh", h.refresh)
	v1.POST("/invitations/inspect", h.inspectInvitation)
	v1.POST("/invitations/accept", h.acceptInvitation)
	v1.POST("/ownership-transfers/confirm", h.confirmOwnership)

	agent := v1.Group("/agent/workspaces/:workspace_id", h.pathIDs(), h.authenticateIntegration())
	agent.POST("/imports", h.agentBeginImport)
	agent.GET("/imports/:import_id", h.agentImportStatus)
	agent.PUT("/imports/:import_id/chunks", h.agentImportChunk)
	agent.POST("/imports/:import_id/finalize", h.agentFinalizeImport)
	agent.GET("/me", h.agentMe)
	agent.GET("/workspaces", h.agentWorkspaces)
	agent.GET("/capabilities", h.agentCapabilities)
	agent.GET("/schema", h.agentSchema)
	agent.GET("/boards", h.agentBoardsList)
	agent.POST("/boards", h.agentBoardCreate)
	agent.GET("/board-catalog", h.agentBoardCatalog)
	agent.GET("/board-templates", h.agentBoardTemplates)
	agent.GET("/boards/:board_id", h.agentBoardMetadata)
	agent.GET("/boards/:board_id/snapshot", h.agentBoardSnapshot)
	agent.GET("/boards/:board_id/pages/:page_id/elements", h.agentBoardElements)
	agent.POST("/boards/:board_id/commands", h.agentBoardChange)
	agent.GET("/boards/:board_id/changes", h.agentBoardChanges)
	agent.GET("/boards/:board_id/history", h.agentBoardHistory)
	agent.GET("/boards/:board_id/operations/:operation_id", h.agentBoardReceipt)
	agent.GET("/collections", h.agentCollections)
	agent.GET("/documents", h.agentDocuments)
	agent.GET("/search", h.agentSearch)
	agent.POST("/documents", h.agentCreate)
	agent.GET("/documents/:document_id/export", h.agentExport)
	agent.POST("/resolve", h.agentResolve)
	agent.GET("/documents/:document_id", h.agentDocument)
	agent.GET("/documents/:document_id/content", h.agentContent)
	agent.GET("/documents/:document_id/blocks", h.agentBlocks)
	agent.GET("/documents/:document_id/children", h.agentBlocks)
	agent.GET("/documents/:document_id/blocks/:block_id", h.agentBlock)
	agent.GET("/documents/:document_id/outline", h.agentOutline)
	agent.GET("/documents/:document_id/changes", h.agentChanges)
	agent.GET("/documents/:document_id/versions", h.agentDocumentVersions)
	agent.POST("/documents/:document_id/versions", h.agentSaveDocumentVersion)
	agent.PUT("/documents/:document_id/versions/:version_id", h.agentEditDocumentVersion)
	agent.GET("/documents/:document_id/versions/:version_id/content", h.agentDocumentVersionContent)
	agent.GET("/documents/:document_id/versions/:version_id/compare", h.agentCompareDocumentVersions)
	agent.POST("/documents/:document_id/versions/:version_id/restore", h.agentRestoreDocumentVersion)
	agent.POST("/documents/:document_id/operations", h.agentApply)
	agent.POST("/documents/:document_id/operations/preview", h.agentPreview)
	agent.GET("/operations/:operation_id", h.agentOperation)
	agent.GET("/shares", h.agentShares)
	agent.POST("/shares", h.agentCreateShare)
	agent.POST("/shares/:share_id/revoke", h.agentRevokeShare)
	agent.POST("/documents/:document_id/assets", h.agentUpload)
	agent.GET("/documents/:document_id/assets/:asset_id", h.agentFile)
	agent.GET("/documents/:document_id/assets/:asset_id/content", h.agentFileContent)
	agent.HEAD("/documents/:document_id/assets/:asset_id/content", h.agentFileContent)
	private := v1.Group("", h.authenticate())
	private.GET("/me", h.me)
	private.PUT("/me/workspace-preference", h.setWorkspacePreference)
	private.PATCH("/me", h.updateProfile)
	private.PUT("/me/avatar", h.setAvatar)
	private.DELETE("/me/avatar", h.clearAvatar)
	private.GET("/me/avatar", h.avatar)
	private.HEAD("/me/avatar", h.avatar)
	private.POST("/auth/logout", h.logout)
	private.GET("/workspaces", h.workspaces)
	private.POST("/workspaces", h.createWorkspace)
	private.GET("/collaborating-documents", h.collaboratingDocuments)
	private.GET("/collaborating-documents/:document_id", h.collaboratingDocument)
	private.POST("/document-invitations/:token/join", h.joinDocument)
	scope := private.Group("/workspaces/:workspace_id", h.pathIDs())
	h.registerModels(scope)
	docAccess := scope.Group("/documents/:document_id", h.documentAccessScope())
	docAccess.GET("/assets/:asset_id/content", h.documentAssetContent)
	docAccess.POST("/assets", h.uploadAsset)
	docAccess.GET("/collaborators", h.documentCollaborators)
	scope.GET("/documents/:document_id/collaborator-users", h.collaboratorUsers)
	scope.PUT("/documents/:document_id/collaborators/:user_id", h.addCollaborator)
	scope.DELETE("/documents/:document_id/collaborators/:user_id", h.removeCollaborator)
	scope.PUT("/documents/:document_id/invitation-link", h.saveInvitationLink)
	scope.POST("/documents/:document_id/join-requests/:user_id/decision", h.decideDocumentRequest)

	scope.GET("/sheets", h.listSheets)
	scope.POST("/sheets", h.createSheet)
	scope.GET("/sheets/:sheet_id", h.getSheet)
	scope.PUT("/sheets/:sheet_id", h.updateSheet)
	scope.GET("/sheets/:sheet_id/records", h.sheetRecords)
	scope.GET("/sheets/:sheet_id/stats", h.sheetStats)
	scope.POST("/sheets/:sheet_id/changes", h.changeSheet)
	scope.GET("/sheets/:sheet_id/forms", h.sheetForms)
	scope.PUT("/sheets/:sheet_id/forms", h.saveSheetForm)
	scope.GET("/integration-tokens", h.integrationTokens)
	scope.POST("/integration-tokens", h.createIntegrationToken)
	scope.POST("/integration-tokens/:token_id/revoke", h.revokeIntegrationToken)
	scope.GET("/shares", h.shares)
	scope.POST("/shares", h.createShare)
	scope.POST("/shares/:share_id/revoke", h.revokeShare)
	scope.GET("/sites", h.sites)
	scope.POST("/sites", h.createSite)
	scope.GET("/sites/:site_id", h.site)
	scope.PUT("/sites/:site_id", h.updateSite)
	scope.GET("/sites/:site_id/sources", h.siteSources)
	scope.GET("/sites/:site_id/preview", h.previewSite)
	scope.POST("/sites/:site_id/publish", h.publishSite)
	scope.POST("/sites/:site_id/activation", h.activateSite)
	scope.GET("/sites/:site_id/releases", h.siteReleases)
	scope.GET("/documents/:document_id/tables/:table_id/public-records", h.publicTablePreview)
	scope.GET("/search", h.search)
	scope.POST("/collections/:collection_id/imports/markdown", h.importMarkdown)
	scope.GET("/documents/:document_id/export/markdown", h.exportDocument)
	scope.HEAD("/documents/:document_id/export/markdown", h.exportDocument)
	scope.GET("/assets", h.assets)
	scope.GET("/quick-notes", h.quickNotes)
	scope.POST("/quick-notes", h.writeQuickNote)
	scope.GET("/quick-notes/summary", h.quickNoteSummary)
	scope.GET("/quick-notes/:quick_note_id", h.quickNote)
	scope.PUT("/quick-notes/:quick_note_id", h.writeQuickNote)
	scope.PATCH("/quick-notes/:quick_note_id", h.patchQuickNote)
	scope.GET("/quick-note-tags", h.quickNoteTags)
	scope.POST("/quick-note-tags", h.writeQuickNoteTag)
	scope.PUT("/quick-note-tags/:tag_id", h.writeQuickNoteTag)
	scope.DELETE("/quick-note-tags/:tag_id", h.writeQuickNoteTag)
	scope.POST("/quick-note-assets", h.uploadQuickNoteAsset)
	scope.GET("/quick-note-assets/:asset_id/content", h.quickNoteAssetContent)
	scope.HEAD("/quick-note-assets/:asset_id/content", h.quickNoteAssetContent)
	scope.POST("/collection-icons", h.uploadCollectionIcon)
	scope.POST("/assets", h.uploadAsset)
	scope.GET("/assets/:asset_id", h.asset)
	scope.GET("/assets/:asset_id/content", h.assetContent)
	scope.HEAD("/assets/:asset_id/content", h.assetContent)
	scope.GET("/invitations", h.invitations)
	scope.POST("/invitations", h.invite)
	scope.POST("/invitations/:invitation_id/resend", h.resendInvitation)
	scope.POST("/invitations/:invitation_id/revoke", h.revokeInvitation)
	scope.GET("/ownership-transfers/current", h.currentOwnership)
	scope.POST("/ownership-transfers", h.transferOwnership)
	scope.POST("/ownership-transfers/:transfer_id/resend", h.resendOwnership)
	scope.POST("/ownership-transfers/:transfer_id/cancel", h.cancelOwnership)
	scope.GET("/members", h.members)
	scope.GET("/mail-status", h.mailStatus)
	scope.GET("/members/:user_id/avatar", h.memberAvatar)
	scope.HEAD("/members/:user_id/avatar", h.memberAvatar)
	scope.PATCH("/members/:user_id", h.changeMember)
	scope.DELETE("/members/:user_id", h.removeMember)
	scope.GET("/collection-groups", h.groups)
	scope.POST("/collection-groups", h.createGroup)
	scope.GET("/collection-groups/:group_id", h.group)
	scope.PATCH("/collection-groups/:group_id", h.updateGroup)
	scope.PUT("/collection-groups/:group_id/archive", h.archiveGroup)
	scope.GET("/collections", h.collections)
	scope.POST("/boards", h.createBoard)
	scope.GET("/boards", h.listBoards)
	scope.GET("/boards/:board_id", h.getBoard)
	scope.GET("/boards/:board_id/pages/:page_id/elements", h.boardElements)
	scope.POST("/boards/:board_id/commands", h.changeBoard)
	scope.GET("/boards/:board_id/changes", h.boardChanges)
	scope.GET("/boards/:board_id/operations/:operation_id", h.boardReceipt)
	scope.GET("/boards/:board_id/history", h.boardHistory)
	scope.GET("/boards/:board_id/snapshot", h.boardSnapshot)
	scope.GET("/boards/:board_id/preview", h.boardPreview)
	scope.HEAD("/boards/:board_id/preview", h.boardPreview)
	scope.POST("/collections", h.createCollection)
	scope.GET("/collections/:collection_id", h.collection)
	scope.PATCH("/collections/:collection_id", h.updateCollection)
	scope.GET("/collections/:collection_id/children", h.children)
	scope.PUT("/collections/:collection_id/order", h.reorderDocuments)
	scope.PUT("/collections/:collection_id/archive", h.archiveCollection)
	scope.GET("/collections/:collection_id/documents", h.documents)
	scope.POST("/collections/:collection_id/documents", h.createDocument)
	docAccess.POST("/tables", h.createTable)
	docAccess.GET("/tables/:table_id", h.tableMetadata)
	docAccess.GET("/tables/:table_id/records", h.tableRecords)
	docAccess.POST("/tables/:table_id/changes", h.changeTable)
	docAccess.GET("/tables/:table_id/export", h.exportTable)
	docAccess.HEAD("/tables/:table_id/export", h.exportTable)
	docAccess.GET("", h.document)
	docAccess.GET("/comments", h.comments)
	docAccess.POST("/comments", h.createComment)
	docAccess.PATCH("/comments/:comment_id", h.updateComment)
	scope.GET("/documents", h.workspaceDocuments)
	scope.GET("/documents/archive", h.archivedDocuments)
	scope.PATCH("/documents/:document_id/location", h.moveDocument)
	scope.PUT("/documents/:document_id/archive", h.archiveDocument)
	docAccess.GET("/content", h.content)
	docAccess.PUT("/content", h.writeContent)
	docAccess.GET("/revisions", h.revisions)
	docAccess.GET("/revisions/:revision/compare", h.compareRevision)
	docAccess.GET("/versions/:version_id/revisions", h.versionRevisions)
	docAccess.GET("/versions", h.documentVersions)
	docAccess.POST("/versions", h.createDocumentVersion)
	docAccess.GET("/versions/:version_id", h.documentVersion)
	docAccess.PUT("/versions/:version_id", h.editDocumentVersion)
	docAccess.GET("/versions/:version_id/content", h.documentVersionContent)
	docAccess.GET("/versions/:version_id/compare", h.compareDocumentVersions)
	docAccess.POST("/versions/:version_id/restore", h.restoreDocumentVersion)
	docAccess.POST("/restore", h.restore)
	docAccess.GET("/blocks", h.blocks)
	docAccess.GET("/blocks/:block_id", h.readDocumentBlock)
	docAccess.GET("/children", h.childrenBlocks)
	docAccess.GET("/outline", h.documentOutline)
	scope.GET("/documents/:document_id/changes", h.documentChanges)
	docAccess.POST("/operations", h.applyDocumentCommands)
	scope.POST("/documents/:document_id/operations/preview", h.previewDocumentCommands)
	docAccess.GET("/operations/:operation_id", h.documentCommandReceipt)
	docAccess.POST("/collaboration", h.enableDocumentCollaboration)
	docAccess.GET("/collaboration", h.documentCollaboration)
	docAccess.POST("/collaboration/updates", h.updateDocumentCollaboration)
	return r, nil
}

func (h *handler) fail(c *gin.Context, err error) { failure(c, h.deps.Logger, err) }

func (h *handler) requestContext() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodHead {
			c.Writer = headWriter{ResponseWriter: c.Writer}
		}
		started := time.Now()
		requestID := uuid.NewString()
		c.Set(requestIDKey, requestID)
		c.Header("X-Request-ID", requestID)
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Cache-Control", "no-store")
		if c.FullPath() == "/api/v1/me/avatar" || c.FullPath() == "/api/v1/workspaces/:workspace_id/members/:user_id/avatar" || c.FullPath() == "/api/v1/workspaces/:workspace_id/assets/:asset_id/content" || c.FullPath() == "/api/v1/workspaces/:workspace_id/quick-note-assets/:asset_id/content" {
			secureContentHeaders(c)
		}
		ctx := c.Request.Context()
		cancel := func() {}
		if c.FullPath() != collaborationSocketPath && c.FullPath() != boardSocketPath {
			ctx, cancel = context.WithTimeout(ctx, h.deps.RequestTimeout)
		}
		defer cancel()
		c.Request = c.Request.WithContext(ctx)
		bodyLimit := h.deps.MaxBodyBytes
		if c.FullPath() == "/api/v1/workspaces/:workspace_id/documents/:document_id/collaboration/updates" {
			bodyLimit = int64(document.MaxCollaborationUpdateBytes*4/3 + collaborationEnvelopeBytes)
		}
		if c.FullPath() == "/api/v1/agent/workspaces/:workspace_id/documents/:document_id/assets" && c.Request.Method == http.MethodPost {
			bodyLimit = min(h.deps.MaxUploadBytes, integration.MaxAgentUploadBytes) + MultipartOverhead
		}
		if (c.FullPath() == "/api/v1/workspaces/:workspace_id/assets" || c.FullPath() == "/api/v1/workspaces/:workspace_id/quick-note-assets") && c.Request.Method == http.MethodPost {
			bodyLimit = h.deps.MaxUploadBytes + MultipartOverhead
		}
		if c.FullPath() == "/api/v1/workspaces/:workspace_id/collection-icons" && c.Request.Method == http.MethodPost {
			bodyLimit = asset.MaxCollectionIconBytes + MultipartOverhead
		}
		if c.FullPath() == "/api/v1/me/avatar" && c.Request.Method == http.MethodPut {
			bodyLimit = asset.MaxAvatarBytes + MultipartOverhead
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, bodyLimit)
		defer func() {
			if recovered := recover(); recovered != nil {
				h.deps.Logger.ErrorContext(
					ctx,
					"Request panicked",
					"request_id",
					requestID,
					"panic_type",
					fmt.Sprintf("%T", recovered),
					"stack",
					string(debug.Stack()),
				)
				if !c.Writer.Written() {
					c.AbortWithStatusJSON(http.StatusInternalServerError, response[any]{
						Code: "INTERNAL_ERROR", Message: "服务内部错误", RequestID: requestID, Data: nil,
					})
				}
				c.Abort()
			}
			route := c.FullPath()
			if route == "" {
				route = "unmatched"
			}
			h.deps.Logger.InfoContext(
				ctx,
				"HTTP request completed",
				"request_id",
				requestID,
				"method",
				c.Request.Method,
				"route",
				route,
				"status",
				c.Writer.Status(),
				"duration_ms",
				time.Since(started).Milliseconds(),
			)
		}()
		c.Next()
	}
}

const actorKey = "orbis.actor"

func (h *handler) authenticate() gin.HandlerFunc {
	return func(c *gin.Context) {
		parts := strings.Fields(c.GetHeader("Authorization"))
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			h.fail(c, fault.Auth())
			return
		}
		actor, err := h.deps.Identity.Authenticate(c.Request.Context(), parts[1])
		if err != nil {
			h.fail(c, err)
			return
		}
		c.Set(actorKey, actor)
		c.Next()
	}
}

func actor(c *gin.Context) identity.Actor { return c.MustGet(actorKey).(identity.Actor) }

func (h *handler) pathIDs() gin.HandlerFunc {
	return func(c *gin.Context) {
		if err := validPathIDs(c); err != nil {
			h.fail(c, err)
			return
		}
		c.Next()
	}
}
