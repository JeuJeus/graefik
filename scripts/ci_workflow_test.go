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
