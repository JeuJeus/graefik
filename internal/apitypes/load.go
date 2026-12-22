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

// ResponseTypeScriptFile is where the UI keeps ResponseTypeScript, from the
// module root.
const ResponseTypeScriptFile = "internal/web/ui/src/model/api.gen.ts"

// ResponseTypeScript is the TypeScript of the JSON the UI reads: the response
// package's Graph and Trace.
func ResponseTypeScript() (string, error) {
	pkg, err := Load("github.com/JeuJeus/graefik/internal/response")
	if err != nil {
		return "", err
	}
	return TypeScript(pkg, []string{"Graph", "Trace"})
}
