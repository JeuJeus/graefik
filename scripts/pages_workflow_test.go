package scripts_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPagesWorkflowDeploysOnlyFromMain(t *testing.T) {
	workflow, err := os.ReadFile(filepath.Join("..", ".github", "workflows", "pages.yml"))
	if err != nil {
		t.Fatal(err)
	}

	// A manual dispatch can pick any branch; without this guard a writer
	// could publish unreviewed content to the live site.
	if !strings.Contains(string(workflow), "if: github.ref == 'refs/heads/main'") {
		t.Error("pages workflow does not restrict the deploy to the main branch")
	}
}

// The site is deployed whole, so every deploy must carry the coverage badge
// too; it is rebuilt after each ci run on main, whose artifact holds the figure.
func TestPagesWorkflowServesTheCoverageBadgeOfTheLastCIRunOnMain(t *testing.T) {
	workflow, err := os.ReadFile(filepath.Join("..", ".github", "workflows", "pages.yml"))
	if err != nil {
		t.Fatal(err)
	}

	for _, want := range []string{
		"workflow_run:\n    workflows: [ci]",
		"gh run download",
		"coverage-badge",
		"actions: read",
		"coverage-badge/*.json",
		"_site/",
	} {
		if !strings.Contains(string(workflow), want) {
			t.Errorf("pages workflow does not contain %q", want)
		}
	}
}
