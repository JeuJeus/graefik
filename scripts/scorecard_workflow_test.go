package scripts_test

import (
	"strings"
	"testing"
)

func readScorecardWorkflow(t *testing.T) string {
	t.Helper()
	return readWorkflow(t, "scorecard.yml")
}

func TestScorecardWorkflowRunsWeeklyAndOnPushesToMainOnly(t *testing.T) {
	workflow := readScorecardWorkflow(t)

	for _, want := range []string{"schedule:", "cron:", "push:\n    branches: [main]"} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
	if strings.Contains(workflow, "pull_request") {
		t.Error("workflow must not run for pull requests: Scorecard publishes its results from the default branch only")
	}
}

func TestScorecardWorkflowPinsEveryActionToACommit(t *testing.T) {
	assertActionsPinned(t, readScorecardWorkflow(t))
}

func TestScorecardWorkflowPublishesResultsWithOnlyThePermissionsItNeeds(t *testing.T) {
	workflow := readScorecardWorkflow(t)

	for _, want := range []string{
		"\npermissions: {}\n",
		"ossf/scorecard-action@",
		"publish_results: true",
		"id-token: write",
		"contents: read",
		"actions: read",
		"persist-credentials: false",
	} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
	if strings.Count(workflow, ": write") != 1 {
		t.Error("workflow must grant only the write permission publishing results needs (the SARIF upload to code scanning is not used)")
	}
}

// The action has no default for the results path: without these two options it
// stops while validating them, before scoring anything.
func TestScorecardWorkflowNamesTheResultsFileAndFormat(t *testing.T) {
	workflow := readScorecardWorkflow(t)

	for _, want := range []string{"results_file: results.sarif", "results_format: sarif"} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
}
