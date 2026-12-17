package scripts_test

import (
	"encoding/json"
	"os/exec"
	"strings"
	"testing"
)

const coverFuncOutput = `github.com/JeuJeus/graefik/internal/graph/build.go:12:	Build		100.0%
github.com/JeuJeus/graefik/internal/graph/build.go:30:	nodes		75.0%
total:							(statements)	87.3%
`

// badgeFor runs the script the way ci does: the output of `go tool cover
// -func` on stdin, the shields.io endpoint JSON on stdout.
func badgeFor(t *testing.T, coverOutput string) map[string]any {
	t.Helper()
	command := exec.CommandContext(t.Context(), "sh", "coverage-badge.sh")
	command.Stdin = strings.NewReader(coverOutput)
	output, err := command.Output()
	if err != nil {
		t.Fatalf("coverage-badge.sh failed: %v", err)
	}
	var badge map[string]any
	if err := json.Unmarshal(output, &badge); err != nil {
		t.Fatalf("output is not JSON: %v\n%s", err, output)
	}
	return badge
}

func TestCoverageBadgeShowsTheTotalAsAShieldsEndpoint(t *testing.T) {
	badge := badgeFor(t, coverFuncOutput)

	want := map[string]any{"schemaVersion": float64(1), "label": "coverage GO", "message": "87.3%"}
	for key, value := range want {
		if badge[key] != value {
			t.Errorf("%s = %v, want %v", key, badge[key], value)
		}
	}
}

func TestCoverageBadgeColourFollowsTheFigure(t *testing.T) {
	for figure, colour := range map[string]string{"95.0%": "brightgreen", "85.0%": "green", "75.0%": "yellowgreen", "65.0%": "yellow", "40.0%": "red"} {
		badge := badgeFor(t, "total:\t(statements)\t"+figure+"\n")

		if badge["color"] != colour {
			t.Errorf("%s: color = %v, want %s", figure, badge["color"], colour)
		}
	}
}
