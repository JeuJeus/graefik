//go:build !js

package wire_test

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// The browser build must not carry the HTTP stack (docs/wasm-demo.md: about 2 MB).
func TestWire_DoesNotDependOnNetHTTP(t *testing.T) {
	output, err := exec.CommandContext(t.Context(), "go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatal(err)
	}

	if slices.Contains(strings.Fields(string(output)), "net/http") {
		t.Error("package wire depends on net/http")
	}
}
