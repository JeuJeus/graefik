package scripts_test

import (
	"regexp"
	"strings"
	"testing"
)

func readScreenshotsWorkflow(t *testing.T) string {
	t.Helper()
	return readWorkflow(t, "screenshots.yml")
}

// jobOf cuts one job's text out of the workflow: from its name to the next job.
func jobOf(t *testing.T, workflow, name string) string {
	t.Helper()
	start := strings.Index(workflow, "\n  "+name+":\n")
	if start < 0 {
		t.Fatalf("screenshots has no job %q", name)
	}
	rest := workflow[start+1:]
	if next := regexp.MustCompile(`\n  [a-z-]+:\n`).FindStringIndex(rest[1:]); next != nil {
		return rest[:next[0]+1]
	}
	return rest
}

// The images go stale when the UI or the demo routing they show changes.
func TestScreenshotsWorkflowRunsWhenTheUIOrTheDemoRoutingChanges(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)

	for _, want := range []string{"pull_request:", "internal/web/ui/**", "e2e/dynamic.yaml", "e2e/compose.yaml", "scripts/screenshots/**", "scripts/screenshots.sh"} {
		if !strings.Contains(workflow, want) {
			t.Errorf("screenshots does not trigger on %q", want)
		}
	}
}

// The pull request's own code (npm, go, the scripts) runs in a job that can
// only read; the job that may write to the branch runs none of it, it copies
// the images the first one made.
func TestScreenshotsWorkflowKeepsTheWriteTokenAwayFromThePullRequestsCode(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)
	take, commit := jobOf(t, workflow, "take"), jobOf(t, workflow, "commit")

	if strings.Contains(take, "contents: write") || !strings.Contains(take, "contents: read") {
		t.Error("the job that runs the pull request's code must only read")
	}
	if strings.Count(workflow, "contents: write") != 1 || !strings.Contains(commit, "contents: write") {
		t.Error("only the commit job may write")
	}
	for _, code := range []string{"npm ", "make ", "go ", "scripts/", "./.github/actions"} {
		if strings.Contains(commit, code) {
			t.Errorf("the commit job runs the pull request's code: %q", code)
		}
	}
	if !strings.Contains(commit, "needs: take") {
		t.Error("the commit job does not wait for the images")
	}
}

// A fork's pull request has a read-only token and must not be handed images
// to commit into someone else's branch: the commit job waits for the first
// job, which is skipped for a fork.
func TestScreenshotsWorkflowRunsOnlyForPullRequestsFromThisRepository(t *testing.T) {
	workflow := readScreenshotsWorkflow(t)

	if !strings.Contains(jobOf(t, workflow, "take"), "if: github.event.pull_request.head.repo.full_name == github.repository") {
		t.Error("the job that takes the images is not restricted to pull requests from this repository")
	}
}

func TestScreenshotsWorkflowPinsEveryActionToACommit(t *testing.T) {
	assertActionsPinned(t, readScreenshotsWorkflow(t))
}
