package apitypes

import (
	"go/importer"
	"go/token"
	"go/types"
)

// Load type-checks the Go package of importPath, its tests left out, from
// source; go/build finds it, in the module of the working directory.
func Load(importPath string) (*types.Package, error) {
	sources, _ := importer.ForCompiler(token.NewFileSet(), "source", nil).(types.ImporterFrom)
	return sources.ImportFrom(importPath, ".", 0)
}
