package scripts_test

import (
	"strings"
	"testing"
)

func readCodeQLWorkflow(t *testing.T) string {
	t.Helper()
	return readWorkflow(t, "codeql.yml")
}

func TestCodeQLWorkflowScansBothLanguagesOnPullRequestsMainAndWeekly(t *testing.T) {
	workflow := readCodeQLWorkflow(t)

	for _, want := range []string{
		"pull_request:",
		"push:\n    branches: [main]",
		"schedule:",
		"go",
		"javascript-typescript",
		"github/codeql-action/init@",
		"github/codeql-action/analyze@",
	} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
	if strings.Contains(workflow, "pull_request_target") {
		t.Error("workflow must not use pull_request_target: it would run with the base repository's token")
	}
}

func TestCodeQLWorkflowPinsEveryActionToACommit(t *testing.T) {
	assertActionsPinned(t, readCodeQLWorkflow(t))
}

func TestCodeQLWorkflowHasOnlyThePermissionsTheUploadNeeds(t *testing.T) {
	workflow := readCodeQLWorkflow(t)

	for _, want := range []string{
		"\npermissions: {}\n",
		"contents: read",
		"security-events: write",
		"persist-credentials: false",
	} {
		if !strings.Contains(workflow, want) {
			t.Errorf("workflow does not contain %q", want)
		}
	}
	if strings.Count(workflow, ": write") != 1 {
		t.Error("workflow must grant only security-events: write")
	}
}
