package scripts_test

import (
	"strings"
	"testing"
)

func readScreenshotsWorkflow(t *testing.T) string {
	t.Helper()
	return readWorkflow(t, "screenshots.yml")
}

// The ruleset requires this check, and a required check that never starts
// blocks the pull request: no path filter, the script decides what matters.
func TestScreenshotsWorkflowRunsOnEveryPullRequestAndRerunsWhenTheDescriptionIsEdited(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)

	if !strings.Contains(workflow, "types: [opened, edited, synchronize, reopened]") {
		t.Error("workflow does not run on opened, edited, synchronize and reopened")
	}
	if strings.Contains(workflow, "paths:") {
		t.Error("workflow filters by path: a required check would stay pending on other pull requests")
	}
	if strings.Contains(workflow, "pull_request_target") {
		t.Error("workflow must not use pull_request_target: it would run with the base repository's token")
	}
}

// The check only reads git history: no token that writes, nothing of the
// branch's code runs.
func TestScreenshotsWorkflowOnlyReadsTheCode(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)

	if !strings.Contains(workflow, "\npermissions: {}\n") || !strings.Contains(workflow, "contents: read") {
		t.Error("workflow does not drop all permissions and then read the contents only")
	}
	if strings.Contains(workflow, "write") {
		t.Error("workflow asks for a write permission")
	}
	if !strings.Contains(workflow, "persist-credentials: false") {
		t.Error("checkout keeps its credentials")
	}
	for _, code := range []string{"npm ", "make ", "go ", "docker ", "./.github/actions"} {
		if strings.Contains(workflow, code) {
			t.Errorf("workflow runs the pull request's code: %q", code)
		}
	}
}

// The commits are compared by history, so all of it is needed, at the head
// commit rather than the merge commit.
func TestScreenshotsWorkflowChecksOutTheHistoryOfTheHeadCommit(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)

	for _, want := range []string{"fetch-depth: 0", "ref: ${{ github.event.pull_request.head.sha }}"} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
}

func TestScreenshotsWorkflowPassesTheDescriptionAndCommitsOnlyThroughEnvironmentVariables(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)

	for _, want := range []string{"PR_BODY: ${{ github.event.pull_request.body }}", "BASE_SHA: ${{ github.event.pull_request.base.sha }}", "HEAD_SHA: ${{ github.event.pull_request.head.sha }}", "bash scripts/check-pr-screenshots.sh"} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
	for _, line := range strings.Split(workflow, "\n") {
		if strings.Contains(line, "${{") && !strings.Contains(line, ": ${{") {
			t.Errorf("an expression outside an environment variable or input: %q", line)
		}
	}
}

// The ruleset names the check by its job.
func TestScreenshotsWorkflowsJobIsNamedAsTheRulesetRequiresIt(t *testing.T) {
	if !strings.Contains(readScreenshotsWorkflow(t), "\njobs:\n  screenshots:\n") {
		t.Error("the workflow's job is not called screenshots")
	}
}

func TestScreenshotsWorkflowPinsEveryActionToACommit(t *testing.T) {
	assertActionsPinned(t, readScreenshotsWorkflow(t))
}
