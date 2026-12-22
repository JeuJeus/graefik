// Command apitypes writes the TypeScript types of the JSON the UI reads, from
// the Go types of internal/response. Run it from the module root:
// go generate ./internal/response does.
package main

import (
	"fmt"
	"go/importer"
	"go/token"
	"go/types"
	"os"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

// outputFile is where the UI keeps the types, from the module root.
const outputFile = "internal/web/ui/src/model/api.gen.ts"

func main() {
	if err := write(); err != nil {
		fmt.Fprintln(os.Stderr, "apitypes:", err)
		os.Exit(1)
	}
}

func write() error {
	typeScript, err := responseTypeScript()
	if err != nil {
		return err
	}
	return os.WriteFile(outputFile, []byte(typeScript), 0o600)
}

// responseTypeScript is the TypeScript of the JSON the UI reads: the response
// package's Graph and Trace.
func responseTypeScript() (string, error) {
	pkg, err := load("github.com/JeuJeus/graefik/internal/response")
	if err != nil {
		return "", err
	}
	return apitypes.TypeScript(pkg, []string{"Graph", "Trace"})
}

// load type-checks the Go package of importPath, its tests left out, from
// source; go/build finds it, in the module of the working directory.
func load(importPath string) (*types.Package, error) {
	sources, _ := importer.ForCompiler(token.NewFileSet(), "source", nil).(types.ImporterFrom)
	return sources.ImportFrom(importPath, ".", 0)
}
