//go:build e2e_k8s

package k8s_test

import "testing"

func TestResolveTool_ReportsAMissingTool(t *testing.T) {
	reported := false
	resolveTool("no-such-tool-for-the-e2e", func(string, ...any) { reported = true })
	if !reported {
		t.Error("a missing tool was not reported")
	}
}
