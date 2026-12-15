package browser_test

import (
	"embed"
	"flag"
	"os"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/browser"
)

// The goldens are what the native build answers. The same test runs under
// WebAssembly (scripts/test-wasm.sh), so a Wasm answer that differs from the
// native one by a byte fails. Regenerate with: go test ./internal/browser -update
//
//go:embed testdata
var testdata embed.FS

var update = flag.Bool("update", false, "rewrite the golden files from the native answers")

func TestAnswers_OnTheExampleSnapshot_MatchTheGoldenFilesByteForByte(t *testing.T) {
	snapshot := readTestdata(t, "snapshot.json")
	answers := map[string]browser.Answer{
		"graph.golden.json":          browser.Graph(snapshot),
		"trace-redirect.golden.json": browser.Trace(snapshot, "web", "http://app.example/api/users"),
		"trace-routed.golden.json":   browser.Trace(snapshot, "websecure", "https://app.example/api/users"),
		"trace-hostile.golden.json":  browser.Trace(snapshot, "websecure", "https://evil.example/"),
	}
	for golden, answer := range answers {
		t.Run(golden, func(t *testing.T) {
			if answer.Status != 200 {
				t.Fatalf("status = %d, body = %q", answer.Status, answer.Body)
			}
			if *update {
				writeGolden(t, golden, answer.Body)
			}
			if want := readTestdata(t, golden); answer.Body != want {
				t.Errorf("answer differs from %s:\n%s", golden, answer.Body)
			}
		})
	}
}

func TestAnswers_OnTheExampleSnapshot_DropSecretsAndKeepPrioritiesExact(t *testing.T) {
	snapshot := readTestdata(t, "snapshot.json")

	graph := browser.Graph(snapshot).Body

	if strings.Contains(graph, "SECRET") || !strings.Contains(graph, `"9223372036854775806"`) {
		t.Errorf("graph holds a secret or lost a priority:\n%s", graph)
	}
}

func readTestdata(t *testing.T, name string) string {
	t.Helper()
	content, err := testdata.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatalf("read %s (run with -update to create the goldens): %v", name, err)
	}
	return string(content)
}

func writeGolden(t *testing.T, name, content string) {
	t.Helper()
	if err := os.WriteFile("testdata/"+name, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}
