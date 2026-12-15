package web_test

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/browser"
	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/traefik/wire"
	"github.com/JeuJeus/graefik/internal/web"
)

// The browser build answers like the server: what the HTTP handler serves for
// a snapshot equals what the browser package answers for its text.
func TestHandler_OnTheBrowserExampleSnapshot_AnswersLikeTheBrowserPackage(t *testing.T) {
	text := readBrowserSnapshot(t)
	routing, err := wire.DecodeSnapshot(strings.NewReader(text))
	if err != nil {
		t.Fatal(err)
	}
	routingGraph, err := graph.Build(routing)
	if err != nil {
		t.Fatal(err)
	}
	handler := web.NewHandler(func(context.Context) (web.Snapshot, error) {
		return web.Snapshot{Routing: routing, Graph: routingGraph}, nil
	}, discardLogger(), options())
	traced := "/api/trace?entrypoint=web&url=" + url.QueryEscape("http://app.example/api/users")

	graphBody := get(t, handler, "/api/graph").Body.String()
	traceBody := get(t, handler, traced).Body.String()

	if want := browser.Graph(text).Body; graphBody != want {
		t.Errorf("graph differs from the browser's:\n%s\nwant\n%s", graphBody, want)
	}
	if want := browser.Trace(text, "web", "http://app.example/api/users").Body; traceBody != want {
		t.Errorf("trace differs from the browser's:\n%s\nwant\n%s", traceBody, want)
	}
}

func readBrowserSnapshot(t *testing.T) string {
	t.Helper()
	text, err := os.ReadFile("../browser/testdata/snapshot.json")
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}
