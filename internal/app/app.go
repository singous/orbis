package app

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"sync"

	"orbis.local/orbis/api"
	appstore "orbis.local/orbis/internal/app/postgres"
	"orbis.local/orbis/internal/asset"
	"orbis.local/orbis/internal/board"
	boardstore "orbis.local/orbis/internal/board/postgres"
	"orbis.local/orbis/internal/bot"
	botstore "orbis.local/orbis/internal/bot/postgres"
	"orbis.local/orbis/internal/collaborator"
	collaboratorstore "orbis.local/orbis/internal/collaborator/postgres"
	"orbis.local/orbis/internal/document"
	"orbis.local/orbis/internal/document/crdtengine"
	docstore "orbis.local/orbis/internal/document/postgres"
	"orbis.local/orbis/internal/identity"
	idstore "orbis.local/orbis/internal/identity/postgres"
	"orbis.local/orbis/internal/integration"
	itstore "orbis.local/orbis/internal/integration/postgres"
	"orbis.local/orbis/internal/models"
	modelstore "orbis.local/orbis/internal/models/postgres"
	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/clock"
	"orbis.local/orbis/internal/platform/config"
	"orbis.local/orbis/internal/platform/database"
	mailadapter "orbis.local/orbis/internal/platform/mail"
	"orbis.local/orbis/internal/platform/security"
	"orbis.local/orbis/internal/platform/storage"
	"orbis.local/orbis/internal/platform/tasks"
	"orbis.local/orbis/internal/platform/thumbnail"
	"orbis.local/orbis/internal/publishing"
	pubstore "orbis.local/orbis/internal/publishing/postgres"
	"orbis.local/orbis/internal/quicknote"
	quickstore "orbis.local/orbis/internal/quicknote/postgres"
	"orbis.local/orbis/internal/search"
	searchstore "orbis.local/orbis/internal/search/postgres"
	"orbis.local/orbis/internal/sharing"
	sharestore "orbis.local/orbis/internal/sharing/postgres"
	"orbis.local/orbis/internal/sheet"
	sheetstore "orbis.local/orbis/internal/sheet/postgres"
	"orbis.local/orbis/internal/table"
	httpapi "orbis.local/orbis/internal/transport/http"
	"orbis.local/orbis/internal/workspace"
	wsstore "orbis.local/orbis/internal/workspace/postgres"
)

type Application struct {
	models                 *models.Service
	stopBots               context.CancelFunc
	botsDone               chan struct{}
	collaborationSockets   *httpapi.CollaborationSockets
	collaborationEngine    *crdtengine.Client
	collaborationSnapshots *tasks.CollaborationSnapshots
	closeOnce              sync.Once
	closeErr               error
	Handler                http.Handler
	pool                   *sql.DB
	objects                *storage.Local
	assets                 *asset.Service
	imports                *tasks.Imports
	versions               *tasks.Versions
	importStore            *appstore.Imports
}

// New checks the schema and owns all resources used by the returned HTTP handler.
func New(ctx context.Context, cfg config.Config, logger *slog.Logger) (*Application, error) {
	return NewWithClock(ctx, cfg, logger, clock.System{})
}

// NewServer starts the background work owned by a running HTTP server.
func NewServer(ctx context.Context, cfg config.Config, logger *slog.Logger) (*Application, error) {
	return newApplication(ctx, cfg, logger, clock.System{}, true)
}

// NewWithClock makes expiry workflows testable without changing the system clock.
func NewWithClock(ctx context.Context, cfg config.Config, logger *slog.Logger, wallClock clock.Clock) (*Application, error) {
	return newApplication(ctx, cfg, logger, wallClock, false)
}

func newApplication(ctx context.Context, cfg config.Config, logger *slog.Logger, wallClock clock.Clock, serve bool) (*Application, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	db, err := database.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	pool, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("obtain PostgreSQL pool: %w", err)
	}
	cleanup := func(err error) (*Application, error) {
		return nil, errors.Join(err, pool.Close())
	}
	if err := database.CheckSchema(ctx, db); err != nil {
		return cleanup(err)
	}
	objects, err := storage.NewLocal(cfg.StorageDirectory)
	if err != nil {
		return cleanup(err)
	}
	cleanup = func(err error) (*Application, error) { return nil, errors.Join(err, objects.Close(), pool.Close()) }
	passwords := security.NewPasswords()
	dummyPassword, err := security.RandomToken()
	if err != nil {
		return cleanup(err)
	}
	dummyHash, err := passwords.Hash(ctx, dummyPassword)
	if err != nil {
		return cleanup(err)
	}
	accounts := identity.New(
		idstore.New(db),
		passwords,
		wallClock,
		cfg.SigningKey,
		cfg.AccessTTL,
		cfg.RefreshTTL,
		dummyHash,
		cfg.LegacyRefreshSecret,
	)
	workspaces := workspace.New(appstore.NewWorkspaces(db), wallClock)
	modelRepo := modelstore.New(db)
	modelService, err := models.New(modelRepo, workspaces, wallClock, protocol.NewClient(), cfg.ModelKey, logger)
	if err != nil {
		return cleanup(err)
	}
	if err = modelRepo.RefreshCatalog(ctx); err != nil {
		return cleanup(fmt.Errorf("refresh model catalog: %w", err))
	}
	mailer, err := mailadapter.New(cfg.Mail)
	if err != nil {
		return cleanup(err)
	}
	publicBaseURL := cfg.Mail.PublicBaseURL
	if publicBaseURL == "" {
		publicBaseURL = publishing.DefaultPublicBaseURL
	}
	actions := workspace.NewActions(wsstore.NewActions(db, wallClock), workspaces, workspace.ActionOptions{
		Accounts: accounts, Mailer: mailer, Clock: wallClock, PublicBaseURL: publicBaseURL, Logger: logger, LegacyTokenSecret: cfg.LegacyActionSecret,
	})
	var collaborationEngine *crdtengine.Client
	var engine document.CollaborationEngine
	if cfg.CollaborationURL != "" {
		collaborationEngine, err = crdtengine.New(cfg.CollaborationURL, cfg.CollaborationKey)
		if err != nil {
			return cleanup(err)
		}
		engine = collaborationEngine
	}
	documentRepo := docstore.NewWithCollaboration(db, engine)
	documents := document.New(
		documentRepo,
		workspaces,
		wallClock,
		security.NewCursorSigner(cfg.SigningKey),
	)
	assets := asset.New(appstore.NewAssets(db, wallClock), workspaces, objects, thumbnail.Normalizer{}, wallClock, cfg.MaxUploadBytes)
	boardCatalog, err := board.ParseCatalog(api.BoardCatalog)
	if err != nil {
		return cleanup(fmt.Errorf("load board catalog: %w", err))
	}
	boardRenderer, err := board.NewRenderer(boardCatalog, api.BoardIcons)
	if err != nil {
		return cleanup(fmt.Errorf("load board resources: %w", err))
	}
	boardProjector := boardstore.NewProjector(boardRenderer)
	publishingRepo, err := pubstore.New(db, publicBaseURL, boardProjector)
	if err != nil {
		return cleanup(err)
	}
	shares := sharing.New(sharestore.New(db, wallClock, publicBaseURL, boardProjector), workspaces, wallClock, cfg.SigningKey, cfg.LegacyActionSecret)
	libraryRepo := appstore.NewLibraryWithCollaboration(db, wallClock, cfg.SigningKey, engine)
	importsRepo := appstore.NewImports(db, libraryRepo, objects, wallClock)
	var importWorkers *tasks.Imports
	var versionWorkers *tasks.Versions
	if cfg.RedisURL != "" {
		source, _ := url.Parse(cfg.DatabaseURL)
		namespace := security.Digest(source.Host + source.Path)[:16]
		importWorkers, err = tasks.StartImports(ctx, cfg.RedisURL, namespace, importsRepo, logger)
		if err != nil {
			return cleanup(err)
		}
		cleanup = func(err error) (*Application, error) {
			return nil, errors.Join(err, importWorkers.Close(), objects.Close(), pool.Close())
		}
		versionWorkers, err = tasks.StartVersions(ctx, cfg.RedisURL, namespace, documentRepo, wallClock, logger)
		if err != nil {
			return cleanup(err)
		}
		cleanup = func(err error) (*Application, error) {
			return nil, errors.Join(err, versionWorkers.Close(), importWorkers.Close(), objects.Close(), pool.Close())
		}
	}
	collaborationSockets := httpapi.NewCollaborationSockets()
	boards := board.New(boardstore.New(db, boardCatalog, security.NewCursorSigner(cfg.SigningKey)), workspaces, wallClock, boardCatalog, boardRenderer)
	// The workspace model adapter is intentionally absent until the shared
	// model service is available. Never fall back to an external model.
	var replies bot.Generator
	bots := bot.New(botstore.New(db), workspaces, wallClock, replies)
	router, err := httpapi.New(httpapi.Dependencies{
		Bots:                 bots,
		Boards:               boards,
		AgentBoards:          integration.NewBoards(appstore.NewAgentBoards(db, wallClock, cfg.SigningKey, boardCatalog, boardRenderer)),
		Models:               modelService,
		QuickNotes:           quicknote.New(quickstore.New(db, engine), workspaces, wallClock),
		CollaborationSockets: collaborationSockets,
		Identity:             accounts, Workspaces: workspaces, Documents: documents,
		Collaborators:         collaborator.New(collaboratorstore.New(db, wallClock), cfg.SigningKey),
		Versions:              document.NewVersions(documentRepo, documents, workspaces, wallClock, security.NewCursorSigner(cfg.SigningKey)),
		VersionHistoryEnabled: versionWorkers != nil,
		Imports:               integration.NewImports(importsRepo, wallClock, importWorkers != nil),
		IntegrationTokens:     integration.NewTokens(itstore.New(db, wallClock), workspaces, wallClock),
		Library:               integration.NewLibrary(libraryRepo, wallClock, objects, cfg.MaxUploadBytes, shares),
		Preferences:           identity.NewPreferences(appstore.NewPreferences(db), wallClock),
		Publishing:            publishing.New(publishingRepo, workspaces, wallClock),
		Sharing:               shares,
		PublicBaseURL:         publicBaseURL,
		Search:                search.New(searchstore.New(db), workspaces),
		Transfers:             integration.NewTransfers(appstore.NewTransfers(db), workspaces, wallClock),
		Sheets:                sheet.New(sheetstore.New(db, cfg.SigningKey, engine), workspaces, wallClock),
		Tables:                table.New(appstore.NewTablesWithCollaboration(db, engine), workspaces, wallClock),
		Actions:               actions,
		Assets:                assets, MaxUploadBytes: cfg.MaxUploadBytes,
		Catalog:  document.NewCatalog(docstore.New(db), workspaces, wallClock),
		Comments: document.NewComments(docstore.New(db), workspaces, wallClock),
		Setup:    NewSetup(appstore.NewSetup(db), accounts), Ready: pool.PingContext,
		Logger: logger, MaxBodyBytes: cfg.MaxBodyBytes, RequestTimeout: cfg.WriteTimeout,
	})
	if err != nil {
		collaborationSockets.Close()
		if collaborationEngine != nil {
			collaborationEngine.Close()
		}
		return cleanup(err)
	}
	var snapshots *tasks.CollaborationSnapshots
	if serve && engine != nil {
		snapshots = tasks.StartCollaborationSnapshots(ctx, documentRepo, wallClock, logger)
	}
	app := &Application{models: modelService, Handler: router, pool: pool, objects: objects, assets: assets, imports: importWorkers, versions: versionWorkers, importStore: importsRepo, collaborationEngine: collaborationEngine, collaborationSockets: collaborationSockets, collaborationSnapshots: snapshots}
	if serve && replies != nil {
		owner, cancel := context.WithCancel(context.WithoutCancel(ctx))
		app.stopBots = cancel
		app.botsDone = make(chan struct{})
		go func() { defer close(app.botsDone); bots.Serve(owner, logger) }()
	}
	return app, nil
}

// Close releases the database pool after request processing has stopped.
func (a *Application) Close() error {
	a.closeOnce.Do(func() {
		if a.stopBots != nil {
			a.stopBots()
			<-a.botsDone
		}
		if a.models != nil {
			a.models.Close()
		}
		if a.collaborationSockets != nil {
			a.collaborationSockets.Close()
		}
		a.collaborationSnapshots.Close()
		if a.collaborationEngine != nil {
			a.collaborationEngine.Close()
		}
		a.closeErr = errors.Join(a.versions.Close(), a.imports.Close(), a.objects.Close(), a.pool.Close())
	})
	return a.closeErr
}

// CleanupAssets performs one bounded maintenance batch without starting a background worker.
func (a *Application) CleanupAssets(ctx context.Context) (int, error) { return a.assets.Cleanup(ctx) }

// CleanupImports removes only expired staged sources in one bounded maintenance batch.
func (a *Application) CleanupImports(ctx context.Context) (int, error) {
	return a.importStore.Cleanup(ctx)
}
