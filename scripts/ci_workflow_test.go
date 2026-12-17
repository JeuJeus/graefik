package scripts_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func readCIWorkflow(t *testing.T) string {
	t.Helper()
	workflow, err := os.ReadFile(filepath.Join("..", ".github", "workflows", "ci.yml"))
	if err != nil {
		t.Fatal(err)
	}
	return string(workflow)
}

// A push to a pull request's branch would run once for the push and once for
// the pull request; the pull request run checks the merge result, so it is the one to keep.
func TestCIWorkflowRunsOnPushesToMainOnly(t *testing.T) {
	if !strings.Contains(readCIWorkflow(t), "  push:\n    branches: [main]\n") {
		t.Error("ci runs on pushes to branches other than main")
	}
}

// The security checks are steps of ci, not a workflow of their own: each job
// costs a rounded-up minute and its own setup.
func TestCIWorkflowRunsTheSecurityChecks(t *testing.T) {
	workflow := readCIWorkflow(t)

	for _, check := range []string{"./gitleaks git", "govulncheck", "run: npm audit\n", "npm audit signatures"} {
		if !strings.Contains(workflow, check) {
			t.Errorf("ci does not run %q", check)
		}
	}
	if !strings.Contains(workflow, "fetch-depth: 0") {
		t.Error("ci does not check out the whole history for the secret scan")
	}
}

// New vulnerabilities appear without code changes.
func TestCIWorkflowRunsWeekly(t *testing.T) {
	if !strings.Contains(readCIWorkflow(t), "  schedule:\n    - cron:") {
		t.Error("ci has no weekly schedule")
	}
}

// The badge shows the figure of main: a pull request must not change it, so
// only a push to main uploads it.
func TestCIWorkflowPublishesTheCoverageBadgeFromMainPushesOnly(t *testing.T) {
	workflow := readCIWorkflow(t)

	for _, step := range []string{"scripts/coverage-badge.sh", "coverage-go.json", "-test.gocoverdir", "name: coverage-badge"} {
		if !strings.Contains(workflow, step) {
			t.Errorf("ci does not contain %q", step)
		}
	}
	if !strings.Contains(workflow, "if: github.ref == 'refs/heads/main' && github.event_name == 'push'") {
		t.Error("ci does not restrict the coverage upload to pushes to main")
	}
}

// The browser run drives the same -cover binary; its coverage counts only if
// it writes into the directory the badge is computed from, before that is read.
func TestCIWorkflowCountsTheBrowserE2ETestsInTheCoverage(t *testing.T) {
	workflow := readCIWorkflow(t)

	browserStep := strings.Index(workflow, "name: Browser tests against the app and a real Traefik")
	badgeStep := strings.Index(workflow, "name: Coverage badge")
	if browserStep < 0 || badgeStep < browserStep {
		t.Fatal("the coverage badge is computed before the browser e2e tests ran")
	}
	if !strings.Contains(workflow[browserStep:badgeStep], "GOCOVERDIR: ${{ runner.temp }}/e2e-cover") {
		t.Error("the browser e2e step does not write coverage")
	}
}

// The UI's shell runs only in a browser: its V8 coverage joins the unit tests'
// lines in the TypeScript badge, computed where the browser tests ran.
func TestCIWorkflowPublishesTheTypeScriptCoverageBadge(t *testing.T) {
	workflow := readCIWorkflow(t)

	browserStep := strings.Index(workflow, "name: Browser tests against the app and a real Traefik")
	badgeStep := strings.Index(workflow, "name: TypeScript coverage badge")
	if browserStep < 0 || badgeStep < browserStep {
		t.Fatal("the TypeScript badge is computed before the browser e2e tests ran")
	}
	if !strings.Contains(workflow[browserStep:badgeStep], "GRAEFIK_E2E_JS_COVERDIR") {
		t.Error("the browser e2e step does not save the V8 coverage")
	}
	for _, want := range []string{"scripts/coverage/typescript.ts", "coverage-ts.json", "--test-reporter=lcov"} {
		if !strings.Contains(workflow, want) {
			t.Errorf("ci does not contain %q", want)
		}
	}
}
