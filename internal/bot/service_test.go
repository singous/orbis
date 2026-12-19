package bot

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"orbis.local/orbis/internal/platform/fault"
)

func TestCommandValidation(t *testing.T) {
	input := Change{Action: StartDraft, BotID: uuid.NewString(), BotVersion: 1, OperationID: uuid.NewString(), Body: "草稿"}
	for _, tc := range []struct {
		name   string
		change func(*Change)
	}{
		{"no actor-supplied operation", func(v *Change) { v.OperationID = "" }},
		{"empty text", func(v *Change) { v.Body = " \n" }},
		{"embedded NUL", func(v *Change) { v.Body = "任务\x00" }},
		{"too long", func(v *Change) { v.Body = strings.Repeat("注", MaxText+1) }},
		{"unknown version", func(v *Change) { v.BotVersion = 0 }},
		{"repeated source", func(v *Change) { id := uuid.NewString(); v.DocumentIDs = []string{id, id} }},
		{"invalid source", func(v *Change) { v.DocumentIDs = []string{uuid.Nil.String()} }},
		{"excess sources", func(v *Change) {
			for range MaxSources + 1 {
				v.DocumentIDs = append(v.DocumentIDs, uuid.NewString())
			}
		}},
		{"invalid action", func(v *Change) { v.Action = "start-and-publish"; v.ExpectedVersion = 2 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v := input
			tc.change(&v)
			problem, ok := errors.AsType[*fault.Error](v.validate())
			if !ok || problem.Kind != fault.Validation {
				t.Fatalf("invalid operation not rejected: %+v", v)
			}
		})
	}
	input.Body = " \t" + strings.Repeat("中", MaxText) + "\n"
	if err := input.validate(); err != nil {
		t.Fatal(err)
	}
	if Title(input.Body) != strings.Repeat("中", MaxTitle) {
		t.Fatal("truncated title split Unicode")
	}
}
func TestFingerprintBindsSelectedMaterial(t *testing.T) {
	original := []Source{{ID: uuid.NewString(), Title: "A", Version: 1}, {ID: uuid.NewString(), Title: "B", Version: 1}}
	h, err := Fingerprint(original, 0)
	if err != nil {
		t.Fatal(err)
	}
	if h2, err := Fingerprint([]Source{original[1], original[0]}, 0); err != nil || h2 == h {
		t.Fatal("source order ignored")
	}
	if _, err := Fingerprint(original, 1); err == nil {
		t.Fatal("accepted an unavailable source")
	}
	original[0].Changed = true
	if _, err := Fingerprint(original, 0); err == nil {
		t.Fatal("accepted an unreviewed version")
	}
}

func TestTaskTransitionConflict(t *testing.T) {
	task := Task{Status: Cancelled, Version: 3}
	for _, action := range []Action{AddMessage, EditMessage, ChangeSources, QueueReply, Cancel} {
		if _, err := task.Next(Change{Action: action, ExpectedVersion: 3}); err == nil {
			t.Fatalf("accepted %s on cancelled", action)
		}
	}
	if next, err := task.Next(Change{Action: Reopen, ExpectedVersion: 3}); err != nil || next != Draft {
		t.Fatal("restore should remain a draft")
	}
	if _, err := task.Next(Change{Action: Reopen, ExpectedVersion: 2}); err == nil {
		t.Fatal("ignored stale revision")
	}
}
