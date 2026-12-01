package config_test

import (
	"strings"
	"testing"

	"orbis.local/orbis/internal/platform/config"
)

func TestAutoMigrateConfiguration(t *testing.T) {
	t.Setenv("ORBIS_DATABASE_URL", "postgres://test:test@localhost/orbis_test")
	t.Setenv("ORBIS_SIGNING_KEY", strings.Repeat("test-key", 8))
	t.Setenv("ORBIS_MAIL_TRANSPORT", "disabled")
	cases := []struct {
		name, value    string
		enabled, valid bool
	}{
		{name: "default", valid: true},
		{name: "disabled", value: "false", valid: true},
		{name: "enabled", value: "true", enabled: true, valid: true},
		{name: "invalid", value: "maybe"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("ORBIS_AUTO_MIGRATE", tc.value)
			cfg, err := config.Load()
			if !tc.valid {
				if err == nil || !strings.Contains(err.Error(), "ORBIS_AUTO_MIGRATE") {
					t.Fatalf("expected auto-migration configuration error, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if cfg.AutoMigrate != tc.enabled {
				t.Fatalf("AutoMigrate = %t, want %t", cfg.AutoMigrate, tc.enabled)
			}
		})
	}
}
