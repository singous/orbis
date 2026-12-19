//go:build integration

package bot_test

import (
	"errors"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/source/file"
)

func TestBotMigrationRejectsDataLoss(t *testing.T) {
	for _, tc := range []struct {
		name     string
		version  uint
		withRun  bool
		expected string
	}{
		{"drafts", 33, false, "Preserve Bot profiles"},
		{"executions", 35, true, "Preserve Bot run history"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := prepareRun(t, setup(t))
			if tc.withRun {
				r.queue(t)
			}
			root, err := filepath.Abs("../../migrations")
			if err != nil {
				t.Fatal(err)
			}
			m, err := migrate.New((&url.URL{Scheme: "file", Path: root}).String(), r.env.URL)
			if err != nil {
				t.Fatal("open owned migration fixture")
			}
			defer func() {
				a, b := m.Close()
				if err := errors.Join(a, b); err != nil {
					t.Error(err)
				}
			}()
			if err := m.Migrate(tc.version); err == nil || !strings.Contains(err.Error(), tc.expected) {
				t.Fatalf("unexpected rollback result %v", err)
			}
			var count int64
			if err := r.env.DB.Table("bot_tasks").Where("id=?", r.request.TaskID).Count(&count).Error; err != nil || count != 1 {
				t.Fatalf("lost task after attempted rollback: %v", err)
			}
			if tc.withRun {
				if err := r.env.DB.Table("bot_runs").Where("task_id=?", r.request.TaskID).Count(&count).Error; err != nil || count != 1 {
					t.Fatalf("lost run: %v", err)
				}
			}
		})
	}
}
