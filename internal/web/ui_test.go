package web_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
	"github.com/JeuJeus/traefik-routing-graph/internal/web"
)

func TestUI_ServesPagesAndAssetsWithCorrectTypes(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())
	tests := map[string]struct {
		path            string
		wantContentType string
	}{
		"index page":       {path: "/", wantContentType: "text/html; charset=utf-8"},
		"app script":       {path: "/ui/dist/app.js", wantContentType: "text/javascript; charset=utf-8"},
		"graph module":     {path: "/ui/dist/graph.js", wantContentType: "text/javascript; charset=utf-8"},
		"style module":     {path: "/ui/dist/style.js", wantContentType: "text/javascript; charset=utf-8"},
		"vendored library": {path: "/ui/vendor/cytoscape.esm.min.mjs", wantContentType: "text/javascript; charset=utf-8"},
		"stylesheet":       {path: "/ui/style.css", wantContentType: "text/css; charset=utf-8"},
		"favicon":          {path: "/ui/favicon.svg", wantContentType: "image/svg+xml"},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			rec := get(t, handler, tt.path)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
			}
			if got := rec.Header().Get("Content-Type"); got != tt.wantContentType {
				t.Errorf("Content-Type = %q, want %q", got, tt.wantContentType)
			}
		})
	}
}

func TestUI_IndexPageLinksTheFavicon(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())

	body := get(t, handler, "/").Body.String()

	const faviconLink = `<link rel="icon" href="/ui/favicon.svg" type="image/svg+xml">`
	if !strings.Contains(body, faviconLink) {
		t.Errorf("index page does not contain %s", faviconLink)
	}
}

func TestUI_IndexPageIsNamedTraefikRoutingGraph(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())

	body := get(t, handler, "/").Body.String()

	for _, want := range []string{"<title>Traefik Routing Graph</title>", "<h1>Traefik Routing Graph</h1>"} {
		if !strings.Contains(body, want) {
			t.Errorf("index page does not contain %s", want)
		}
	}
}

func TestUI_NoDirectoryListingsOrSources(t *testing.T) {
	handler := web.NewHandler(staticSource(graph.Graph{}), discardLogger(), options())
	for _, path := range []string{"/ui/", "/ui/vendor/", "/ui/dist/", "/ui/src/graph.ts", "/ui/src/graph.test.ts"} {
		t.Run(path, func(t *testing.T) {
			if rec := get(t, handler, path); rec.Code != http.StatusNotFound {
				t.Errorf("status = %d, want %d", rec.Code, http.StatusNotFound)
			}
		})
	}
}
