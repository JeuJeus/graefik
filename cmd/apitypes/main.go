// Command apitypes writes the TypeScript types of the JSON the UI reads, from
// the Go types of internal/response. Run it from the module root:
// go generate ./internal/response does.
package main

import (
	"errors"
	"fmt"
	"go/importer"
	"go/token"
	"go/types"
	"os"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

const (
	// outputFile is where the UI keeps the types, from the module root.
	outputFile      = "internal/web/ui/src/model/api.gen.ts"
	responsePackage = "github.com/JeuJeus/graefik/internal/response"
	// outputFileMode is read and write for the owner only: the widest mode
	// gosec (G306) accepts for a written file.
	outputFileMode = 0o600
)

// rootTypes are the response package's types the UI reads: what /api/graph and
// /api/trace answer.
func rootTypes() []string { return []string{"Graph", "Trace"} }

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
	return os.WriteFile(outputFile, []byte(typeScript), outputFileMode)
}

// responseTypeScript is the TypeScript of the JSON the UI reads: the response
// package's Graph and Trace.
func responseTypeScript() (string, error) {
	pkg, err := load(responsePackage)
	if err != nil {
		return "", err
	}
	return apitypes.TypeScript(pkg, rootTypes())
}

// load type-checks the Go package of importPath, its tests left out, from
// source; go/build finds it, in the module of the working directory.
func load(importPath string) (*types.Package, error) {
	sources, isImporterFrom := importer.ForCompiler(token.NewFileSet(), "source", nil).(types.ImporterFrom)
	if !isImporterFrom {
		return nil, errors.New("the source importer cannot import from a directory")
	}
	return sources.ImportFrom(importPath, ".", 0)
}
