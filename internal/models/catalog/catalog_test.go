package catalog

import (
	"testing"

	"orbis.local/orbis/internal/models/protocol"
)

func TestProviderCatalog(t *testing.T) {
	ids := map[string]bool{}
	for _, p := range Providers {
		if ids[p.ID] || p.Name == "" || protocol.Kind(p.Default) == "" {
			t.Fatalf("invalid provider %q", p.ID)
		}
		if p.ID == "custom" && (p.Name != "自定义" || p.URL != "") {
			t.Fatal("custom provider must be neutral")
		}
		ids[p.ID] = true
	}
	for _, entry := range Entries {
		if _, match := Lookup("custom", entry.ID, protocol.Kind(entry.Protocol)); match {
			t.Fatal("alias inherited a vendor spec")
		}
	}
}
