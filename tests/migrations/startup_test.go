//go:build integration

package migrations_test

import (
	"context"
	"errors"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/source/file"

	"orbis.local/orbis/migrations"
	"orbis.local/orbis/tests/testenv"
)

func TestBackendStartupAutoMigration(t *testing.T) {
	const previousVersion = 28
	env := testenv.New(t)
	source, err := filepath.Abs("../../migrations")
	if err != nil {
		t.Fatal(err)
	}
	runner, err := migrate.New((&url.URL{Scheme: "file", Path: source}).String(), env.URL)
	if err != nil {
		t.Fatal("open startup migration fixture")
	}
	downErr := runner.Migrate(previousVersion)
	sourceErr, databaseErr := runner.Close()
	if err := errors.Join(downErr, sourceErr, databaseErr); err != nil {
		t.Fatal(err)
	}

	tmp := t.TempDir()
	binary := filepath.Join(tmp, "orbis-server")
	buildCtx, cancelBuild := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancelBuild()
	build := exec.CommandContext(buildCtx, filepath.Join(runtime.GOROOT(), "bin", "go"), "-C", "../..",
		"build", "-o", binary, "./cmd/server")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build backend: %v\n%s", err, output)
	}
	// Keep the port occupied so the server exits when startup reaches the listener.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := listener.Close(); err != nil {
			t.Error(err)
		}
	})

	run := func(autoMigrate, wantError string) {
		t.Helper()
		ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
		defer cancel()
		command := exec.CommandContext(ctx, binary, "serve")
		command.Env = slices.DeleteFunc(os.Environ(), func(value string) bool { return strings.HasPrefix(value, "ORBIS_") })
		command.Env = append(command.Env, "ORBIS_DATABASE_URL="+env.URL,
			"ORBIS_SIGNING_KEY="+strings.Repeat("test-key", 8), "ORBIS_MAIL_TRANSPORT=disabled",
			"ORBIS_STORAGE_DIR="+tmp, "ORBIS_LISTEN_ADDRESS="+listener.Addr().String())
		if autoMigrate != "" {
			command.Env = append(command.Env, "ORBIS_AUTO_MIGRATE="+autoMigrate)
		}
		output, err := command.CombinedOutput()
		if err == nil || !strings.Contains(string(output), wantError) {
			t.Fatalf("expected server to exit with %q, got %v\n%s", wantError, err, output)
		}
	}
	checkSchema := func(version int, dirty bool) {
		t.Helper()
		var state struct {
			Version int
			Dirty   bool
		}
		if err := env.DB.Table("schema_migrations").Take(&state).Error; err != nil {
			t.Fatal(err)
		}
		if state.Version != version || state.Dirty != dirty {
			t.Fatalf("schema = (%d, %t), want (%d, %t)", state.Version, state.Dirty, version, dirty)
		}
	}

	run("", "database schema is not supported")
	checkSchema(previousVersion, false)
	if err := env.DB.Exec("UPDATE schema_migrations SET dirty = true").Error; err != nil {
		t.Fatal(err)
	}
	run("true", "migrate database before startup")
	checkSchema(previousVersion, true)
	if err := env.DB.Exec("UPDATE schema_migrations SET dirty = false").Error; err != nil {
		t.Fatal(err)
	}
	run("true", "listen:")
	checkSchema(migrations.Version, false)
	run("true", "listen:")
	checkSchema(migrations.Version, false)
}
