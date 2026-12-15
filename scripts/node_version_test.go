package scripts_test

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The UI builds and its tests run on .nvmrc's Node; the module's tests run
// on the Node copied into the TinyGo image. Dependabot bumps the image on its
// own, so a new major there must wait for .nvmrc.
func TestTinyGoImageRunsTheNodeOfNvmrc(t *testing.T) {
	nvmrc, err := os.ReadFile(filepath.Join("..", ".nvmrc"))
	if err != nil {
		t.Fatal(err)
	}
	dockerfile, err := os.ReadFile(filepath.Join("tinygo", "Dockerfile"))
	if err != nil {
		t.Fatal(err)
	}

	want := strings.TrimPrefix(strings.TrimSpace(string(nvmrc)), "v")
	match := regexp.MustCompile(`(?m)^FROM node:(\d+)-`).FindSubmatch(dockerfile)
	if match == nil || string(match[1]) != want {
		t.Errorf("scripts/tinygo/Dockerfile node major = %q, want .nvmrc's %q", match, want)
	}
}
