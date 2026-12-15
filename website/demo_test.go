package website_test

import (
	"os"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/browser"
)

// The demo shows this file at once, so it must be a snapshot the module
// accepts, with something for each tab to show: a LAN entrypoint beside the
// public one, the findings people come for, and routers Traefik orders by chance.
func TestDemoSample_GivesEveryTabSomethingToShow(t *testing.T) {
	sample, err := os.ReadFile("demo/sample.json")
	if err != nil {
		t.Fatal(err)
	}

	answer := browser.Graph(string(sample))

	if answer.Status != 200 {
		t.Fatalf("status = %d, body %q", answer.Status, answer.Body)
	}
	for _, shown := range []string{
		`"zone":"lan"`,
		`"check":"public-without-login"`,
		`"check":"login-elsewhere"`,
		`"check":"unused-service"`,
		`"ties":[`,
	} {
		if !strings.Contains(answer.Body, shown) {
			t.Errorf("the sample's graph lacks %s", shown)
		}
	}
}
