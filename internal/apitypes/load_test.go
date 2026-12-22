package apitypes_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

func TestLoad_TypeChecksThePackageFromSource(t *testing.T) {
	pkg, err := apitypes.Load("github.com/JeuJeus/graefik/internal/response")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}

	if got, want := pkg.Path(), "github.com/JeuJeus/graefik/internal/response"; got != want {
		t.Errorf("Path() = %q, want %q", got, want)
	}
	if pkg.Scope().Lookup("Graph") == nil {
		t.Errorf("package %s has no Graph", pkg.Path())
	}
}
