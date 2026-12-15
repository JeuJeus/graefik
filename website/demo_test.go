package website_test

import (
	"os"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/browser"
)

// The demo shows this file at once, so it must be a snapshot the module accepts
// and it must have something to see: a public host without a login.
func TestDemoSample_IsASnapshotWithSomethingToSee(t *testing.T) {
	sample, err := os.ReadFile("demo/sample.json")
	if err != nil {
		t.Fatal(err)
	}

	answer := browser.Graph(string(sample))

	if answer.Status != 200 {
		t.Fatalf("status = %d, body %q", answer.Status, answer.Body)
	}
	if !strings.Contains(answer.Body, `"check":"public-without-login"`) {
		t.Error("the sample has no public host without a login to find")
	}
}
