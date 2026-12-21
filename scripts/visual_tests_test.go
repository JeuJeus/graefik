package scripts_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The image brings the browser, the npm package drives it: Playwright refuses
// to run when their versions differ. Dependabot bumps each on its own, so
// both must be raised together.
func TestPlaywrightImageHasTheVersionOfTheNpmPackage(t *testing.T) {
	dockerfile, err := os.ReadFile(filepath.Join("playwright", "Dockerfile"))
	if err != nil {
		t.Fatal(err)
	}
	want := playwrightVersion(t)

	match := regexp.MustCompile(`(?m)^FROM mcr\.microsoft\.com/playwright:v([\d.]+)-\w+@sha256:[0-9a-f]{64}$`).FindSubmatch(dockerfile)
	if match == nil || string(match[1]) != want {
		t.Errorf("scripts/playwright/Dockerfile = %q, want version %q pinned by digest", match, want)
	}
}

func playwrightVersion(t *testing.T) string {
	t.Helper()
	content, err := os.ReadFile(filepath.Join("..", "package.json"))
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		DevDependencies map[string]string `json:"devDependencies"`
	}
	if err := json.Unmarshal(content, &manifest); err != nil {
		t.Fatal(err)
	}
	return manifest.DevDependencies["@playwright/test"]
}

// Only what CI compares keeps the baselines true; the difference images are
// needed to see what changed without the pinned image at hand.
func TestCIWorkflowComparesTheScreenshotsAndKeepsWhatDiffered(t *testing.T) {
	workflow := readCIWorkflow(t)

	compareStep := strings.Index(workflow, "run: scripts/test-visual.sh\n")
	uploadStep := strings.Index(workflow, "path: test-results/visual/run\n")
	if compareStep < 0 || uploadStep < compareStep {
		t.Fatal("ci does not compare the screenshots and then keep what differed")
	}
	if !strings.Contains(workflow[compareStep:uploadStep], "if: failure()") {
		t.Error("ci keeps the difference images of runs that passed")
	}
}
