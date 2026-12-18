package scripts_test

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func readWorkflow(t *testing.T, fileName string) string {
	t.Helper()
	workflows, err := os.OpenRoot(filepath.Join("..", ".github", "workflows"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := workflows.Close(); err != nil {
			t.Error(err)
		}
	})
	workflow, err := workflows.ReadFile(fileName)
	if err != nil {
		t.Fatal(err)
	}
	return string(workflow)
}

func readDocsWorkflow(t *testing.T) string {
	t.Helper()
	return readWorkflow(t, "docs-check.yml")
}

// assertActionsPinned fails for every action not pinned to a commit SHA with its
// version in a comment; actions of this repository (./) have no version to pin.
func assertActionsPinned(t *testing.T, workflow string) {
	t.Helper()
	pinned := regexp.MustCompile(`uses: \S+@[0-9a-f]{40} # v`)

	for _, line := range strings.Split(workflow, "\n") {
		if strings.Contains(line, "uses:") && !strings.Contains(line, "uses: ./") && !pinned.MatchString(line) {
			t.Errorf("action not pinned to a commit SHA with its version: %q", line)
		}
	}
}

func TestDocsWorkflowRunsOnPullRequestsAndRerunsWhenTheDescriptionIsEdited(t *testing.T) {
	workflow := readDocsWorkflow(t)

	if !strings.Contains(workflow, "types: [opened, edited, synchronize, reopened]") {
		t.Error("workflow does not run on opened, edited, synchronize and reopened")
	}
	if strings.Contains(workflow, "pull_request_target") {
		t.Error("workflow must not use pull_request_target: it would run with the base repository's token")
	}
}

func TestDocsWorkflowHasNoPermissionsBeyondReadingTheCode(t *testing.T) {
	workflow := readDocsWorkflow(t)

	if !strings.Contains(workflow, "\npermissions: {}\n") {
		t.Error("workflow does not drop all permissions at the top")
	}
	if strings.Contains(workflow, "write") {
		t.Error("workflow asks for a write permission")
	}
}

func TestDocsWorkflowPinsEveryActionToACommit(t *testing.T) {
	assertActionsPinned(t, readDocsWorkflow(t))
}

func TestDocsWorkflowPassesTheDescriptionOnlyThroughAnEnvironmentVariable(t *testing.T) {
	workflow := readDocsWorkflow(t)
	description := "${{ github.event.pull_request.body }}"

	if !strings.Contains(workflow, "PR_BODY: "+description) {
		t.Error("workflow does not hand the description to the check as PR_BODY")
	}
	if strings.Count(workflow, "github.event.pull_request.body") != 1 {
		t.Error("the description must be referenced exactly once, in the environment variable")
	}
}

func TestDocsWorkflowSkipsDependabotPullRequests(t *testing.T) {
	if !strings.Contains(readDocsWorkflow(t), "github.event.pull_request.user.login != 'dependabot[bot]'") {
		t.Error("workflow does not exempt Dependabot pull requests")
	}
}
