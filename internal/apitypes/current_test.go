package apitypes_test

import (
	"os"
	"testing"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

// The UI compiles against the committed file, so a Go change that alters the
// JSON fails here until the file is generated again.
func TestResponseTypeScript_MatchesTheCommittedFile(t *testing.T) {
	want, err := apitypes.ResponseTypeScript()
	if err != nil {
		t.Fatalf("ResponseTypeScript: %v", err)
	}
	committed, err := os.ReadFile("../../" + apitypes.ResponseTypeScriptFile)
	if err != nil {
		t.Fatalf("read the committed file: %v", err)
	}

	if string(committed) != want {
		t.Errorf("%s is out of date: run go generate ./internal/response", apitypes.ResponseTypeScriptFile)
	}
}
