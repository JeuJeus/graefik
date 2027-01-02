package web_test

import (
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/web"
)

// What `go list` reports without a module: the toolchain's own code, and the
// runtime TinyGo builds into the Wasm module, whose notice the page shows only
// with the module.
var toolchains = []string{"Go standard library", "TinyGo"}

var noticeName = regexp.MustCompile(`<li class="notice"[^>]*><span class="notice-name">([^<]+)</span>`)

func TestUI_AboutNoticesNameExactlyTheSoftwareCompiledIn(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())

	got := noticeNames(get(t, handler, "/").Body.String())

	server := exec.CommandContext(t.Context(), "go", "list", "-deps", "-f", moduleOfEachPackage, "../../cmd/graefik")
	wasm := exec.CommandContext(t.Context(), "go", "list", "-deps", "-f", moduleOfEachPackage, "../../cmd/wasm")
	wasm.Env = slices.Concat(os.Environ(), []string{"GOOS=js", "GOARCH=wasm"})
	want := slices.Sorted(slices.Values(lo.Uniq(slices.Concat(toolchains, dependencies(t, server), dependencies(t, wasm)))))
	if !slices.Equal(got, want) {
		t.Errorf("About dialog notices = %q, want %q: one per module compiled into the server or the Wasm module", got, want)
	}
}

func noticeNames(page string) []string {
	return slices.Sorted(slices.Values(lo.Map(noticeName.FindAllStringSubmatch(page, -1), func(match []string, _ int) string { return match[1] })))
}

// For `go list -f`: the module of each package, empty for Graefik's own and the standard library.
const moduleOfEachPackage = "{{with .Module}}{{if not .Main}}{{.Path}}{{end}}{{end}}"

// dependencies lists the modules other than Graefik's own that a `go list` of moduleOfEachPackage names.
func dependencies(t *testing.T, list *exec.Cmd) []string {
	t.Helper()
	out, err := list.Output()
	if err != nil {
		t.Fatalf("%s: %v", list, err)
	}
	return lo.Uniq(strings.Fields(string(out)))
}
