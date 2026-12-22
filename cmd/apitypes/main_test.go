package main

import (
	"go/constant"
	"go/types"
	"os"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

// Both checks read the response package as the generator does; it is loaded
// once, as loading from source takes seconds.
func TestResponse(t *testing.T) {
	pkg, err := load(responsePackage)
	if err != nil {
		t.Fatalf("load: %v", err)
	}

	// The UI compiles against the committed file, so a Go change that alters
	// the JSON fails here until the file is generated again.
	t.Run("the committed TypeScript is current", func(t *testing.T) {
		want, err := apitypes.TypeScript(pkg, rootTypes())
		if err != nil {
			t.Fatalf("TypeScript: %v", err)
		}
		committed, err := os.ReadFile("../../" + outputFile)
		if err != nil {
			t.Fatalf("read the committed file: %v", err)
		}
		if string(committed) != want {
			t.Errorf("%s is out of date: run go generate ./internal/response", outputFile)
		}
	})

	// The response passes a guard through unchanged, none spelled out; the UI
	// accepts only the way guards, so a domain guard missing there would make
	// it refuse every graph.
	t.Run("every domain guard is a way guard", func(t *testing.T) {
		graphPackage, _ := lo.Find(pkg.Imports(), func(imported *types.Package) bool { return imported.Name() == "graph" })
		domainGuards := lo.Without(stringConstants(t, graphPackage, "Guard"), "")
		if missing := lo.Without(domainGuards, stringConstants(t, pkg, "wayGuard")...); len(missing) > 0 {
			t.Errorf("graph guards %q are no wayGuard constants", missing)
		}
	})
}

// stringConstants are the values of the string constants of the named type
// in pkg.
func stringConstants(t *testing.T, pkg *types.Package, typeName string) []string {
	t.Helper()
	if pkg == nil || pkg.Scope().Lookup(typeName) == nil {
		t.Fatalf("no type %s", typeName)
	}
	named := pkg.Scope().Lookup(typeName).Type()
	return lo.FilterMap(pkg.Scope().Names(), func(name string, _ int) (string, bool) {
		c, isConstant := pkg.Scope().Lookup(name).(*types.Const)
		if !isConstant || !types.Identical(c.Type(), named) {
			return "", false
		}
		return constant.StringVal(c.Val()), true
	})
}
