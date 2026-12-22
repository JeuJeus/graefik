// Command apitypes writes the TypeScript types of the JSON the UI reads, from
// the Go types of internal/response. Run it from the module root:
// go generate ./internal/response does.
package main

import (
	"fmt"
	"os"

	"github.com/JeuJeus/graefik/internal/apitypes"
)

func main() {
	if err := write(); err != nil {
		fmt.Fprintln(os.Stderr, "apitypes:", err)
		os.Exit(1)
	}
}

func write() error {
	typeScript, err := apitypes.ResponseTypeScript()
	if err != nil {
		return err
	}
	return os.WriteFile(apitypes.ResponseTypeScriptFile, []byte(typeScript), 0o600)
}
